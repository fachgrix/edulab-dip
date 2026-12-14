let appData = null;
let monthlyChart = null;

let currentPage = "home";
let currentChannel = "all";
let currentDateRange = "7";
let supabaseClient = null;
let supabaseDataClient = null;
let activeDataSource = "none";
let dailyAggregationCache = null;
let currentUser = null;
let currentUserRole = "applicant";
let analyticsDataFetchPromise = null;

const ANALYTICS_PAGES = ["overview", "channel", "funnel", "table"];
const ADMIN_ONLY_PAGES = ["overview", "channel", "funnel", "table", "scholarship_review"];

const SUPABASE_URL = "https://frybivulkprzhtgccehj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_gScSFQOzA5SSxTL5vsX6Ew_dxAeliKg";

const CHANNEL_TRAFFIC_KEYS = {
  "Google Ads": "google_ads",
  Instagram: "instagram",
  "Twitter/X": "twitter_x",
  Website: "website"
};

/* ================= ELEMENTS ================= */
const landingPage = document.getElementById("landingPage");
const registerPage = document.getElementById("registerPage");
const loginPage = document.getElementById("loginPage");
const dashboardPage = document.getElementById("dashboardPage");
const app = document.getElementById("app");

const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");

const goToLogin = document.getElementById("goToLogin");
const goToRegister = document.getElementById("goToRegister");
const logoutButton = document.getElementById("logoutButton");

const channelFilter = document.getElementById("channelFilter");
const dateFilter = document.getElementById("dateFilter");
const analyticsFilterGroup = document.getElementById("analyticsFilterGroup");
const adminAnalyticsMenuGroup = document.getElementById("adminAnalyticsMenuGroup");
const headerRoleBadge = document.getElementById("headerRoleBadge");
const sidebarRoleLabel = document.getElementById("sidebarRoleLabel");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCurrentUserDisplayName() {
  if (!currentUser) return "Peserta";
  const metaName = currentUser.user_metadata && currentUser.user_metadata.full_name;
  if (metaName && String(metaName).trim()) {
    return String(metaName).trim();
  }
  if (currentUser.email) {
    return currentUser.email.split("@")[0];
  }
  return "Peserta";
}

async function resolveCurrentUserRole(user) {
  if (!user || !user.id) return "applicant";

  const client = createSupabaseClient();

  try {
    const { data, error } = await client
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!error && data && data.role) {
      return String(data.role).toLowerCase() === "admin" ? "admin" : "applicant";
    }
  } catch (err) {
    console.warn("Gagal memeriksa user_roles:", err);
  }

  try {
    const { data: profileData, error: profileErr } = await client
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (!profileErr && profileData && profileData.role) {
      return String(profileData.role).toLowerCase() === "admin" ? "admin" : "applicant";
    }
  } catch (err) {
    // Abaikan jika profiles tidak memiliki kolom role
  }

  return "applicant";
}

function configureSidebarByRole(role) {
  const isAdmin = role === "admin";

  if (headerRoleBadge) {
    headerRoleBadge.textContent = isAdmin ? "Admin" : "Peserta";
    headerRoleBadge.classList.toggle("admin", isAdmin);
  }

  if (sidebarRoleLabel) {
    sidebarRoleLabel.textContent = isAdmin ? "Admin Beasiswa 2026" : "Portal Peserta 2026";
  }

  if (adminAnalyticsMenuGroup) {
    if (isAdmin) {
      adminAnalyticsMenuGroup.classList.remove("hidden");
      adminAnalyticsMenuGroup.setAttribute("aria-hidden", "false");
      adminAnalyticsMenuGroup.innerHTML = `
        <span class="menu-group-label">ANALYTICS ADMIN</span>
        <nav class="menu" aria-label="Menu Analytics Admin">
          <button type="button" class="menu-item" data-page="scholarship_review">Scholarship Review</button>
          <button type="button" class="menu-item" data-page="overview">Ringkasan</button>
          <button type="button" class="menu-item" data-page="channel">Analisis Channel</button>
          <button type="button" class="menu-item" data-page="funnel">Funnel Penerimaan</button>
          <button type="button" class="menu-item" data-page="table">Tabel Data</button>
        </nav>
      `;
    } else {
      adminAnalyticsMenuGroup.innerHTML = "";
      adminAnalyticsMenuGroup.classList.add("hidden");
      adminAnalyticsMenuGroup.setAttribute("aria-hidden", "true");
    }
  }
}

/* ================= PAGE SWITCHING ================= */
let registrationFormDraftState = {};
let pageScrollPositions = {};
let activeRevealObserver = null;

function isReducedMotionPreferred() {
  return Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function triggerElementEntrance(element, className) {
  if (!element || isReducedMotionPreferred()) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

function showLandingPage() {
  if (landingPage) landingPage.classList.remove("hidden");
  registerPage.classList.add("hidden");
  loginPage.classList.add("hidden");
  dashboardPage.classList.add("hidden");
  triggerElementEntrance(landingPage, "page-transition-enter");
  window.scrollTo(0, 0);
}

function showRegisterPage() {
  if (landingPage) landingPage.classList.add("hidden");
  registerPage.classList.remove("hidden");
  loginPage.classList.add("hidden");
  dashboardPage.classList.add("hidden");
  triggerElementEntrance(registerPage, "page-transition-enter");
  window.scrollTo(0, 0);
}

function showLoginPage() {
  if (landingPage) landingPage.classList.add("hidden");
  registerPage.classList.add("hidden");
  loginPage.classList.remove("hidden");
  dashboardPage.classList.add("hidden");
  triggerElementEntrance(loginPage, "page-transition-enter");
  window.scrollTo(0, 0);
}

async function showDashboardPage() {
  if (landingPage) landingPage.classList.add("hidden");
  registerPage.classList.add("hidden");
  loginPage.classList.add("hidden");
  dashboardPage.classList.remove("hidden");
  triggerElementEntrance(dashboardPage, "page-transition-enter");
  window.scrollTo(0, 0);

  currentUser = await getCurrentSupabaseUser();
  currentUserRole = await resolveCurrentUserRole(currentUser);
  configureSidebarByRole(currentUserRole);

  setupNavigation();
  setupFilters();
  setActiveMenu("home");
  renderPage("home");

  if (currentUserRole === "admin") {
    ensureAnalyticsDataLoaded();
  }

  if (window.EduLabChatbot) {
    window.EduLabChatbot.onDashboardReady();
  }
}

function createSupabaseClient() {
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error("Supabase client belum dimuat.");
  }

  if (!supabaseClient) {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: {
        fetch: function (url, options = {}) {
          return fetch(url, {
            ...options,
            cache: "no-store"
          });
        }
      }
    });
  }
window.eduLabSupabase = supabaseClient;
  return supabaseClient;
}

function createSupabaseDataClient() {
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error("Supabase client belum dimuat.");
  }

  if (!supabaseDataClient) {
    supabaseDataClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "edufunnel-anon-data-client"
      },
      global: {
        fetch: function (url, options = {}) {
          return fetch(url, {
            ...options,
            cache: "no-store"
          });
        }
      }
    });
  }

  return supabaseDataClient;
}

function setButtonLoading(button, isLoading, loadingText) {
  if (!button) return;

  if (isLoading) {
    button.dataset.defaultText = button.textContent;
    button.textContent = loadingText;
    button.disabled = true;
    return;
  }

  button.textContent = button.dataset.defaultText || button.textContent;
  button.disabled = false;
}

async function getCurrentSupabaseUser() {
  const client = createSupabaseClient();
  const { data, error } = await client.auth.getUser();

  if (error) return null;

  return data.user || null;
}

/* ================= AUTH ================= */
goToLogin.addEventListener("click", showLoginPage);
goToRegister.addEventListener("click", showRegisterPage);

registerForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const name = document.getElementById("registerName").value.trim();
  const email = document.getElementById("registerEmail").value.trim();
  const password = document.getElementById("registerPassword").value;
  const confirmPassword = document.getElementById("confirmPassword").value;
  const submitButton = registerForm.querySelector("button[type='submit']");

  if (password !== confirmPassword) {
    alert("Password dan Confirm Password tidak sama.");
    return;
  }

  try {
    setButtonLoading(submitButton, true, "Creating...");

    const client = createSupabaseClient();
    const { data, error } = await client.auth.signUp({
      email: email,
      password: password,
      options: {
        data: {
          full_name: name
        }
      }
    });

    if (error) throw error;

    registerForm.reset();

    if (data.session) {
      showDashboardPage();
      return;
    }

    alert("Akun berhasil dibuat. Jika Supabase meminta verifikasi email, cek inbox sebelum login.");
    showLoginPage();
  } catch (error) {
    console.error("Gagal membuat akun Supabase:", error);
    alert(error.message || "Akun gagal dibuat.");
  } finally {
    setButtonLoading(submitButton, false);
  }
});

loginForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  const submitButton = loginForm.querySelector("button[type='submit']");

  try {
    setButtonLoading(submitButton, true, "Signing in...");

    const client = createSupabaseClient();
    const { error } = await client.auth.signInWithPassword({
      email: email,
      password: password
    });

    if (error) throw error;

    loginForm.reset();
    showDashboardPage();
  } catch (error) {
    console.error("Gagal login Supabase:", error);
    alert("Login gagal: " + error.message);
  }finally {
    setButtonLoading(submitButton, false);
  }
});

logoutButton.addEventListener("click", async function () {
  try {
    const client = createSupabaseClient();
    await client.auth.signOut();
  } catch (error) {
    console.error("Gagal logout Supabase:", error);
  }

  currentUser = null;
  currentUserRole = "applicant";
  configureSidebarByRole("applicant");
  showLandingPage();
});

/* ================= FETCH DATA ================= */
function getLocalEduFunnelData() {
  if (!window.eduFunnelData) return null;

  return JSON.parse(JSON.stringify(window.eduFunnelData));
}

function validateEduFunnelData(data) {
  return data && Array.isArray(data.sources);
}

function mapSupabaseData(summaryRow, sourcesRows, trafficRows, dailyRows) {
  const safeSummaryRow = summaryRow && typeof summaryRow === "object"
    ? summaryRow
    : {};
  let safeSourcesRows = Array.isArray(sourcesRows) ? sourcesRows : [];
  const safeTrafficRows = Array.isArray(trafficRows) ? trafficRows : [];
  const safeDailyRows = Array.isArray(dailyRows) ? dailyRows : [];

  if (!summaryRow) {
    console.warn("Supabase: summary_metrics kosong. Menggunakan nilai summary default 0.");
  }

  if (safeSourcesRows.length === 0) {
    console.warn(
      "Supabase: funnel_sources kosong. Menggunakan kerangka channel agar data harian tetap dapat dirender."
    );

    safeSourcesRows = Object.keys(CHANNEL_TRAFFIC_KEYS).map(function (channelName, index) {
      return {
        name: channelName,
        pengunjung: 0,
        daftar: 0,
        test: 0,
        daftar_ulang: 0,
        berkuliah: 0,
        conversion_rate: 0,
        drop_off: 100,
        progression_rates: {},
        attrition_rates: {},
        ranking: index + 1,
        status: "No Data"
      };
    });
  }

  if (safeTrafficRows.length === 0) {
    console.warn("Supabase: monthly_channel_traffic kosong.");
  }

  if (safeDailyRows.length === 0) {
    console.warn("Supabase: daily_channel_traffic kosong.");
  }

  const requiredDailyFields = [
    "date",
    "channel",
    "pengunjung",
    "daftar",
    "test",
    "daftar_ulang",
    "berkuliah"
  ];

  safeDailyRows.forEach(function (row, index) {
    const missingFields = requiredDailyFields.filter(function (field) {
      return !Object.prototype.hasOwnProperty.call(row, field);
    });

    if (missingFields.length > 0) {
      console.warn(
        `Supabase: daily_channel_traffic baris ${index + 1} tidak memiliki kolom: ${missingFields.join(", ")}. Nilai yang hilang memakai default.`
      );
    }
  });

  const summary = {
    total_pengunjung: Number(safeSummaryRow.total_pengunjung || 0),
    total_daftar: Number(safeSummaryRow.total_daftar || 0),
    total_test: Number(safeSummaryRow.total_test || 0),
    total_daftar_ulang: Number(safeSummaryRow.total_daftar_ulang || 0),
    total_berkuliah: Number(safeSummaryRow.total_berkuliah || 0)
  };

  const conversionRate = Number(formatConversionRate(
    calculateConversionRate(summary.total_pengunjung, summary.total_berkuliah)
  ));

  return {
    metadata: {
      project_name: safeSummaryRow.project_name || "EduLab Analytics",
      period: safeSummaryRow.period || "2025",
      generated_by: safeSummaryRow.generated_by || "Supabase"
    },
    summary: summary,
    metric_cards: [
      {
        title: "Total Pengunjung",
        value: summary.total_pengunjung
      },
      {
        title: "Total Diterima",
        value: summary.total_berkuliah
      },
      {
        title: "Tingkat Penerimaan",
        value: conversionRate
      }
    ],
    funnel_stages: safeSummaryRow.funnel_stages || [
      "Pengunjung",
      "Pendaftar",
      "Seleksi Berkas",
      "Wawancara",
      "Diterima"
    ],
    funnel_data: safeSummaryRow.funnel_data || [
      summary.total_pengunjung,
      summary.total_daftar,
      summary.total_test,
      summary.total_daftar_ulang,
      summary.total_berkuliah
    ],
    sources: safeSourcesRows.map(function (source, index) {
      const visitors = Number(source.pengunjung || 0);
      const enrolled = Number(source.berkuliah || 0);
      const sourceConversionRate = calculateConversionRate(visitors, enrolled);

      return {
        name: source.name || `Channel ${index + 1}`,
        pengunjung: visitors,
        daftar: Number(source.daftar || 0),
        test: Number(source.test || 0),
        daftar_ulang: Number(source.daftar_ulang || 0),
        berkuliah: enrolled,
        conversion_rate: Number(formatConversionRate(sourceConversionRate)),
        drop_off: visitors > 0
          ? Number(formatConversionRate(100 - sourceConversionRate))
          : 0,
        progression_rates: source.progression_rates || {},
        attrition_rates: source.attrition_rates || {},
        ranking: Number(source.ranking || index + 1),
        status: source.status || "No Data"
      };
    }),
    monthly_channel_traffic: safeTrafficRows.map(function (item) {
      return {
        ...item,
        month_order: Number(item.month_order || 0),
        month: item.month || "",
        google_ads: Number(item.google_ads || 0),
        instagram: Number(item.instagram || 0),
        twitter_x: Number(item.twitter_x || 0),
        website: Number(item.website || 0),
        daftar: Number(item.daftar || 0),
        test: Number(item.test || 0),
        daftar_ulang: Number(item.daftar_ulang || 0),
        berkuliah: Number(item.berkuliah || 0)
      };
    }),
    daily_channel_traffic: safeDailyRows.map(function (item) {
      return {
        date: item.date || "",
        channel: item.channel || "Unknown",
        pengunjung: Number(item.pengunjung || 0),
        daftar: Number(item.daftar || 0),
        test: Number(item.test || 0),
        daftar_ulang: Number(item.daftar_ulang || 0),
        berkuliah: Number(item.berkuliah || 0)
      };
    })
  };
}

async function fetchSupabaseData() {
  const client = createSupabaseDataClient();

  async function fetchSummaryMetrics() {
    let result = await client
      .from("summary_metrics")
      .select("*")
      .eq("period", "2025")
      .maybeSingle();

    if (result.error) {
      console.warn(
        "Supabase: summary_metrics dengan filter period gagal. Mencoba ulang tanpa filter.",
        result.error
      );

      result = await client
        .from("summary_metrics")
        .select("*")
        .limit(1)
        .maybeSingle();
    }

    return result;
  }

  async function fetchFunnelSources() {
    let result = await client
      .from("funnel_sources")
      .select("*")
      .eq("period", "2025")
      .order("id", { ascending: true });

    if (result.error) {
      console.warn(
        "Supabase: funnel_sources dengan filter period gagal. Mencoba ulang tanpa filter.",
        result.error
      );

      result = await client
        .from("funnel_sources")
        .select("*");
    }

    if (Array.isArray(result.data)) {
      result.data.sort(function (sourceA, sourceB) {
        return Number(sourceA.id || 0) - Number(sourceB.id || 0);
      });
    }

    return result;
  }

  async function fetchMonthlyTraffic() {
    let result = await client
      .from("monthly_channel_traffic")
      .select("*")
      .eq("period", "2025")
      .order("month_order", { ascending: true });

    if (result.error) {
      console.warn(
        "Supabase: monthly_channel_traffic dengan filter period gagal. Mencoba ulang tanpa filter.",
        result.error
      );

      result = await client
        .from("monthly_channel_traffic")
        .select("*");
    }

    if (Array.isArray(result.data)) {
      result.data.sort(function (monthA, monthB) {
        return Number(monthA.month_order || 0) - Number(monthB.month_order || 0);
      });
    }

    return result;
  }

  async function fetchDailyTraffic() {
    return client
      .from("daily_channel_traffic")
      .select("*");
  }

  const [summaryResult, sourcesResult, trafficResult, dailyResult] = await Promise.all([
    fetchSummaryMetrics(),
    fetchFunnelSources(),
    fetchMonthlyTraffic(),
    fetchDailyTraffic()
  ]);

  const queryResults = [
    { name: "summary_metrics", result: summaryResult },
    { name: "funnel_sources", result: sourcesResult },
    { name: "monthly_channel_traffic", result: trafficResult },
    { name: "daily_channel_traffic", result: dailyResult }
  ];

  queryResults.forEach(function (query) {
    if (query.result.error) {
      console.warn(
        `Supabase: ${query.name} tidak dapat dibaca. Dashboard tetap memakai tabel Supabase lain yang tersedia.`,
        query.result.error
      );
    }
  });

  const successfulQueries = queryResults.filter(function (query) {
    return !query.result.error;
  });

  if (successfulQueries.length === 0) {
    throw new Error("Semua query tabel Supabase gagal.");
  }

  const dailyRows = dailyResult.error || !Array.isArray(dailyResult.data)
    ? []
    : dailyResult.data;

  console.log("RAW daily_channel_traffic:", dailyRows);

  const mappedData = mapSupabaseData(
    summaryResult.error ? null : summaryResult.data,
    sourcesResult.error ? [] : sourcesResult.data,
    trafficResult.error ? [] : trafficResult.data,
    dailyRows
  );

  if (!dailyResult.error) {
    activeDataSource = "SUPABASE";
  }

  console.log("DATA SUPABASE", mappedData);

  return mappedData;
}

async function fetchJsonFallbackData() {
  if (window.location.protocol !== "file:") {
    const response = await fetch("data_funnel.json");

    if (response.ok) {
      return response.json();
    }
  }

  const localData = getLocalEduFunnelData();

  if (validateEduFunnelData(localData)) {
    return localData;
  }

  throw new Error("Fallback data_funnel tidak tersedia.");
}

async function ensureAnalyticsDataLoaded() {
  if (appData) return appData;
  if (analyticsDataFetchPromise) return analyticsDataFetchPromise;

  analyticsDataFetchPromise = (async function () {
    try {
      appData = await fetchSupabaseData();
      activeDataSource = "SUPABASE";
      console.info("EduLab Analytics data source: SUPABASE");
      return appData;
    } catch (error) {
      activeDataSource = "supabase-error";
      console.error(
        "SUPABASE FETCH FAILED: dashboard tidak menerima data terbaru dari Supabase.",
        error
      );
      console.warn(
        "EduLab Analytics akan mencoba data_funnel.json sebagai fallback. Data fallback mungkin tidak sama dengan database."
      );

      const fallbackData = await fetchJsonFallbackData();

      if (!validateEduFunnelData(fallbackData)) {
        throw new Error("Format fallback data_funnel tidak valid.");
      }

      appData = fallbackData;
      activeDataSource = "json-fallback";
      console.warn("EduLab Analytics data source: JSON FALLBACK", fallbackData);
      return appData;
    } finally {
      analyticsDataFetchPromise = null;
    }
  })();

  return analyticsDataFetchPromise;
}

async function fetchEduFunnelData(targetPage = "overview") {
  try {
    app.innerHTML = `
      <section class="loading-state">
        <h2>Loading data...</h2>
        <p>Sedang mengambil data dashboard dari Supabase.</p>
      </section>
    `;

    await ensureAnalyticsDataLoaded();
    setupNavigation();
    setupFilters();
    renderPage(targetPage);
  } catch (error) {
    console.error("Gagal mengambil data analytics:", error);
    app.innerHTML = `
      <section class="empty-state">
        <h2>Data gagal dimuat</h2>
        <p>Query Supabase gagal dan fallback data_funnel tidak tersedia.</p>
      </section>
    `;
  }
}

/* ================= NAVIGATION ================= */
function saveCurrentRegistrationFormState() {
  const regForm = document.getElementById("scholarshipRegistrationForm");
  if (!regForm) return;

  regForm.querySelectorAll("input:not([type='file']), select, textarea").forEach(function (field) {
    if (field.id && !field.readOnly) {
      registrationFormDraftState[field.id] = field.value;
    }
  });
}

function restoreRegistrationFormState() {
  const regForm = document.getElementById("scholarshipRegistrationForm");
  if (!regForm) return;

  regForm.querySelectorAll("input:not([type='file']), select, textarea").forEach(function (field) {
    if (
      field.id &&
      !field.readOnly &&
      Object.prototype.hasOwnProperty.call(registrationFormDraftState, field.id)
    ) {
      field.value = registrationFormDraftState[field.id];
    }

    field.addEventListener("input", function () {
      if (field.id && !field.readOnly) {
        registrationFormDraftState[field.id] = field.value;
      }
    });
  });
}

function setupScrollRevealAnimations() {
  if (activeRevealObserver) {
    activeRevealObserver.disconnect();
    activeRevealObserver = null;
  }

  if (!app) return;

  const revealTargets = app.querySelectorAll(
    ".summary-card, .wl-glass-card, .card, .channel-card, .wl-timeline-item"
  );

  if (isReducedMotionPreferred() || !("IntersectionObserver" in window)) {
    revealTargets.forEach(function (el) {
      el.classList.remove("reveal-on-scroll");
      el.classList.add("is-visible");
    });
    return;
  }

  activeRevealObserver = new IntersectionObserver(
    function (entries, observer) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    {
      root: null,
      rootMargin: "0px 0px -36px 0px",
      threshold: 0.08
    }
  );

  revealTargets.forEach(function (el, index) {
    const staggerMs = Math.min(index % 4, 3) * 45;
    el.style.setProperty("--reveal-delay", `${staggerMs}ms`);
    el.classList.add("reveal-on-scroll");
    activeRevealObserver.observe(el);
  });
}

function setupSmoothAnchorLinks() {
  if (!app) return;
  const anchorLinks = app.querySelectorAll(".sch-anchor-bar a[href^='#']");
  if (anchorLinks.length === 0) return;

  anchorLinks.forEach(function (link) {
    link.addEventListener("click", function (event) {
      const targetId = link.getAttribute("href").slice(1);
      const targetSection = document.getElementById(targetId);
      if (!targetSection) return;

      event.preventDefault();
      anchorLinks.forEach(function (a) {
        a.classList.remove("is-active");
      });
      link.classList.add("is-active");

      targetSection.scrollIntoView({
        behavior: isReducedMotionPreferred() ? "auto" : "smooth",
        block: "start"
      });
    });
  });
}

function closeSidebarDrawerIfOpen() {
  const sidebar = document.getElementById("dashboardSidebar");
  const toggle = document.getElementById("mobileNavToggle");
  if (sidebar && sidebar.classList.contains("is-open")) {
    sidebar.classList.remove("is-open");
    document.body.classList.remove("nav-open");
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
    }
  }
}

function navigateToDashboardPage(page) {
  if (ADMIN_ONLY_PAGES.includes(page) && currentUserRole !== "admin") {
    page = "home";
  }

  if (currentPage) {
    pageScrollPositions[currentPage] = window.scrollY || 0;
  }
  saveCurrentRegistrationFormState();

  closeSidebarDrawerIfOpen();
  setActiveMenu(page);
  renderPage(page);

  const savedScroll = pageScrollPositions[page] || 0;
  window.scrollTo({
    top: savedScroll,
    behavior: "auto"
  });
}

function setupNavigation() {
  const menuItems = document.querySelectorAll(".menu-item");

  menuItems.forEach(function (item) {
    item.onclick = function () {
      navigateToDashboardPage(item.dataset.page);
    };
  });
}

function setActiveMenu(page) {
  const menuItems = document.querySelectorAll(".menu-item");

  menuItems.forEach(function (item) {
    item.classList.remove("active");

    if (item.dataset.page === page) {
      item.classList.add("active");
    }
  });
}

/* ================= FILTER ================= */
function setupFilters() {
  if (channelFilter) {
    channelFilter.onchange = function () {
      currentChannel = channelFilter.value;
      renderPage(currentPage);
    };
  }

  if (dateFilter) {
    dateFilter.onchange = function () {
      currentDateRange = dateFilter.value;
      renderPage(currentPage);
    };
  }
}

/* ================= DATE RANGE DATA ================= */
function getMonthlyChannelTraffic() {
  return appData.monthly_channel_traffic || [
    { month: "Jan", google_ads: 19, instagram: 18, twitter_x: 23, website: 18 },
    { month: "Feb", google_ads: 25, instagram: 22, twitter_x: 23, website: 20 },
    { month: "Mar", google_ads: 14, instagram: 16, twitter_x: 14, website: 16 },
    { month: "Apr", google_ads: 18, instagram: 23, twitter_x: 21, website: 29 },
    { month: "May", google_ads: 29, instagram: 23, twitter_x: 24, website: 20 },
    { month: "Jun", google_ads: 29, instagram: 13, twitter_x: 15, website: 27 },
    { month: "Jul", google_ads: 12, instagram: 25, twitter_x: 17, website: 21 },
    { month: "Aug", google_ads: 24, instagram: 26, twitter_x: 23, website: 31 },
    { month: "Sep", google_ads: 19, instagram: 27, twitter_x: 15, website: 21 },
    { month: "Oct", google_ads: 24, instagram: 26, twitter_x: 15, website: 14 },
    { month: "Nov", google_ads: 15, instagram: 21, twitter_x: 21, website: 15 },
    { month: "Dec", google_ads: 28, instagram: 26, twitter_x: 16, website: 19 }
  ];
}

function getLatestMonthlyTraffic() {
  const monthlyData = getMonthlyChannelTraffic();

  if (monthlyData.length === 0) {
    return null;
  }

  const hasMonthOrder = monthlyData.some(function (item) {
    return Number(item.month_order || 0) > 0;
  });

  if (!hasMonthOrder) {
    return monthlyData[monthlyData.length - 1];
  }

  return monthlyData.reduce(function (latest, item) {
    return Number(item.month_order || 0) > Number(latest.month_order || 0)
      ? item
      : latest;
  }, monthlyData[0]);
}

function getDailyChannelTraffic() {
  return Array.isArray(appData.daily_channel_traffic)
    ? appData.daily_channel_traffic
    : [];
}

function parseDailyTrafficDate(value) {
  if (!value) return null;

  const parsedDate = new Date(`${value}T00:00:00`);

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
}

function getAggregatedDailyData(range = currentDateRange, channel = currentChannel) {
  const dailyRows = getDailyChannelTraffic();
  const cacheKey = `${range}:${channel}`;

  if (
    dailyAggregationCache
    && dailyAggregationCache.key === cacheKey
    && dailyAggregationCache.rowsReference === dailyRows
  ) {
    return dailyAggregationCache.result;
  }

  if (dailyRows.length === 0) {
    console.warn(
      "Supabase: daily_channel_traffic kosong total. Menggunakan funnel_sources sebagai fallback."
    );

    const fallbackSources = (Array.isArray(appData.sources) ? appData.sources : [])
      .filter(function (source) {
        return channel === "all" || source.name === channel;
      })
      .map(function (source) {
        const visitors = Number(source.pengunjung || 0);
        const enrolled = Number(source.berkuliah || 0);
        const conversionRate = calculateConversionRate(visitors, enrolled);

        return {
          ...source,
          pengunjung: visitors,
          daftar: Number(source.daftar || 0),
          test: Number(source.test || 0),
          daftar_ulang: Number(source.daftar_ulang || 0),
          berkuliah: enrolled,
          conversion_rate: Number(formatConversionRate(conversionRate)),
          drop_off: visitors > 0 ? Number(formatConversionRate(100 - conversionRate)) : 0
        };
      });
    const fallbackSummary = fallbackSources.reduce(function (totals, source) {
      totals.total_pengunjung += Number(source.pengunjung || 0);
      totals.total_daftar += Number(source.daftar || 0);
      totals.total_test += Number(source.test || 0);
      totals.total_daftar_ulang += Number(source.daftar_ulang || 0);
      totals.total_berkuliah += Number(source.berkuliah || 0);

      return totals;
    }, {
      total_pengunjung: 0,
      total_daftar: 0,
      total_test: 0,
      total_daftar_ulang: 0,
      total_berkuliah: 0
    });
    const fallbackResult = {
      range: range,
      channel: channel,
      latestDate: null,
      rows: [],
      sources: fallbackSources,
      summary: fallbackSummary,
      conversion_rate: calculateConversionRate(
        fallbackSummary.total_pengunjung,
        fallbackSummary.total_berkuliah
      ),
      source: "funnel_sources_fallback"
    };

    dailyAggregationCache = {
      key: cacheKey,
      rowsReference: dailyRows,
      result: fallbackResult
    };

    console.log("FINAL AGGREGATED DATA:", fallbackResult);

    return fallbackResult;
  }

  const datedRows = dailyRows
    .map(function (item) {
      return {
        item: item,
        parsedDate: parseDailyTrafficDate(item.date)
      };
    })
    .filter(function (entry) {
      return entry.parsedDate;
    });

  const latestDate = datedRows.length > 0
    ? datedRows.reduce(function (latest, entry) {
      return entry.parsedDate > latest ? entry.parsedDate : latest;
    }, datedRows[0].parsedDate)
    : null;
  let rangeRows = dailyRows;

  if (latestDate && range === "7") {
    const latestDates = [...new Set(
      datedRows.map(function (entry) {
        return entry.item.date;
      })
    )]
      .sort(function (dateA, dateB) {
        return parseDailyTrafficDate(dateB) - parseDailyTrafficDate(dateA);
      })
      .slice(0, 7);
    const latestDateSet = new Set(latestDates);

    rangeRows = datedRows
      .filter(function (entry) {
        return latestDateSet.has(entry.item.date);
      })
      .map(function (entry) {
        return entry.item;
      });
  }

  if (latestDate && range === "month") {
    rangeRows = datedRows
      .filter(function (entry) {
        return entry.parsedDate.getFullYear() === latestDate.getFullYear()
          && entry.parsedDate.getMonth() === latestDate.getMonth();
      })
      .map(function (entry) {
        return entry.item;
      });
  }

  if (latestDate && range === "year") {
    rangeRows = datedRows
      .filter(function (entry) {
        return entry.parsedDate.getFullYear() === latestDate.getFullYear();
      })
      .map(function (entry) {
        return entry.item;
      });
  }

  const filteredRows = channel === "all"
    ? rangeRows
    : rangeRows.filter(function (item) {
      return item.channel === channel;
    });
  const grouped = filteredRows.reduce(function (totals, item) {
    const channelName = item.channel;

    if (!totals[channelName]) {
      totals[channelName] = {
        pengunjung: 0,
        daftar: 0,
        test: 0,
        daftar_ulang: 0,
        berkuliah: 0
      };
    }

    totals[channelName].pengunjung += Number(item.pengunjung || 0);
    totals[channelName].daftar += Number(item.daftar || 0);
    totals[channelName].test += Number(item.test || 0);
    totals[channelName].daftar_ulang += Number(item.daftar_ulang || 0);
    totals[channelName].berkuliah += Number(item.berkuliah || 0);

    return totals;
  }, {});
  const selectedChannels = channel === "all"
    ? Object.keys(CHANNEL_TRAFFIC_KEYS)
    : [channel];
  const sources = selectedChannels.map(function (channelName, index) {
    const counts = grouped[channelName] || {
      pengunjung: 0,
      daftar: 0,
      test: 0,
      daftar_ulang: 0,
      berkuliah: 0
    };
    const visitors = Number(counts.pengunjung);
    const enrolled = Number(counts.berkuliah);
    const conversionRate = calculateConversionRate(visitors, enrolled);

    return {
      name: channelName,
      pengunjung: visitors,
      daftar: Number(counts.daftar),
      test: Number(counts.test),
      daftar_ulang: Number(counts.daftar_ulang),
      berkuliah: enrolled,
      conversion_rate: conversionRate.toFixed(2),
      drop_off: Number((100 - conversionRate).toFixed(2)),
      progression_rates: {},
      attrition_rates: {},
      ranking: index + 1,
      status: visitors === 0 ? "No Data" : conversionRate >= 5 ? "Stable" : "Alert"
    };
  });
  const summary = sources.reduce(function (totals, source) {
    totals.total_pengunjung += Number(source.pengunjung);
    totals.total_daftar += Number(source.daftar);
    totals.total_test += Number(source.test);
    totals.total_daftar_ulang += Number(source.daftar_ulang);
    totals.total_berkuliah += Number(source.berkuliah);

    return totals;
  }, {
    total_pengunjung: 0,
    total_daftar: 0,
    total_test: 0,
    total_daftar_ulang: 0,
    total_berkuliah: 0
  });
  const result = {
    range: range,
    channel: channel,
    latestDate: latestDate ? latestDate.toISOString().slice(0, 10) : null,
    rows: filteredRows,
    sources: sources,
    summary: summary,
    conversion_rate: calculateConversionRate(
      summary.total_pengunjung,
      summary.total_berkuliah
    ),
    source: "daily_channel_traffic"
  };

  dailyAggregationCache = {
    key: cacheKey,
    rowsReference: dailyRows,
    result: result
  };

  console.log("FINAL AGGREGATED DATA:", result);

  return result;
}

function getChartDataByDateRange() {
  const monthlyData = getMonthlyChannelTraffic();
  const latestMonth = getLatestMonthlyTraffic();
  const dailySources = getAggregatedDailyData(currentDateRange, "all").sources;
  const dailyVisitors = dailySources.reduce(function (totals, source) {
    totals[source.name] = Number(source.pengunjung);
    return totals;
  }, {});
  const dailyChartData = [
    {
      month: "Daily Traffic",
      google_ads: Number(dailyVisitors["Google Ads"] || 0),
      instagram: Number(dailyVisitors.Instagram || 0),
      twitter_x: Number(dailyVisitors["Twitter/X"] || 0),
      website: Number(dailyVisitors.Website || 0)
    }
  ];

  if (currentDateRange === "7") {
    dailyChartData[0].month = "Last 7 Days";
    return dailyChartData;
  }

  if (currentDateRange === "month" || currentDateRange === "30") {
    return latestMonth ? [latestMonth] : dailyChartData;
  }

  if (currentDateRange === "year") {
    return monthlyData.length > 0 ? monthlyData : dailyChartData;
  }

  return [];
}

function getAggregatedYearlyData(channel = currentChannel) {
  const yearlySources = (Array.isArray(appData.sources) ? appData.sources : [])
    .filter(function (source) {
      return channel === "all" || source.name === channel;
    })
    .map(function (source) {
      const visitors = Number(source.pengunjung || 0);
      const enrolled = Number(source.berkuliah || 0);
      const conversionRate = calculateConversionRate(visitors, enrolled);

      return {
        ...source,
        pengunjung: visitors,
        daftar: Number(source.daftar || 0),
        test: Number(source.test || 0),
        daftar_ulang: Number(source.daftar_ulang || 0),
        berkuliah: enrolled,
        conversion_rate: Number(formatConversionRate(conversionRate)),
        drop_off: visitors > 0 ? Number(formatConversionRate(100 - conversionRate)) : 0
      };
    });
  const summary = yearlySources.reduce(function (totals, source) {
    totals.total_pengunjung += Number(source.pengunjung);
    totals.total_daftar += Number(source.daftar);
    totals.total_test += Number(source.test);
    totals.total_daftar_ulang += Number(source.daftar_ulang);
    totals.total_berkuliah += Number(source.berkuliah);

    return totals;
  }, {
    total_pengunjung: 0,
    total_daftar: 0,
    total_test: 0,
    total_daftar_ulang: 0,
    total_berkuliah: 0
  });

  const yearlyConversionRate = calculateConversionRate(
    summary.total_pengunjung,
    summary.total_berkuliah
  );

  return {
    range: "year",
    channel: channel,
    sources: yearlySources,
    summary: summary,
    conversion_rate: Number(formatConversionRate(yearlyConversionRate)),
    source: "funnel_sources"
  };
}

function getMonthlyChannelStageValue(monthRow, trafficKey, stage) {
  const candidateKeys = [
    `${trafficKey}_${stage}`,
    `${stage}_${trafficKey}`
  ];
  const matchingKey = candidateKeys.find(function (key) {
    return Object.prototype.hasOwnProperty.call(monthRow, key);
  });

  return matchingKey ? Number(monthRow[matchingKey] || 0) : null;
}

function getAggregatedMonthlyData(channel = currentChannel) {
  const latestMonth = getLatestMonthlyTraffic();

  if (!latestMonth) {
    console.warn("Supabase: monthly_channel_traffic kosong. Tidak ada metrik This Month.");

    return {
      range: "month",
      channel: channel,
      sources: [],
      summary: {
        total_pengunjung: 0,
        total_daftar: 0,
        total_test: 0,
        total_daftar_ulang: 0,
        total_berkuliah: 0
      },
      conversion_rate: 0,
      source: "monthly_channel_traffic"
    };
  }

  const channelEntries = Object.entries(CHANNEL_TRAFFIC_KEYS)
    .filter(function ([channelName]) {
      return channel === "all" || channelName === channel;
    });
  const hasPerChannelFunnel = channelEntries.every(function ([, trafficKey]) {
    return ["daftar", "test", "daftar_ulang", "berkuliah"].every(function (stage) {
      return getMonthlyChannelStageValue(latestMonth, trafficKey, stage) !== null;
    });
  });
  const allPerChannelEntries = Object.entries(CHANNEL_TRAFFIC_KEYS);
  const perChannelFunnelHasData = allPerChannelEntries.some(function ([, trafficKey]) {
    return ["daftar", "test", "daftar_ulang", "berkuliah"].some(function (stage) {
      return Number(getMonthlyChannelStageValue(latestMonth, trafficKey, stage) || 0) > 0;
    });
  });
  let sources = [];

  if (hasPerChannelFunnel && perChannelFunnelHasData) {
    sources = channelEntries.map(function ([channelName, trafficKey], index) {
      const visitors = Number(latestMonth[trafficKey] || 0);
      const daftar = getMonthlyChannelStageValue(latestMonth, trafficKey, "daftar");
      const test = getMonthlyChannelStageValue(latestMonth, trafficKey, "test");
      const daftarUlang = getMonthlyChannelStageValue(latestMonth, trafficKey, "daftar_ulang");
      const enrolled = getMonthlyChannelStageValue(latestMonth, trafficKey, "berkuliah");
      const conversionRate = calculateConversionRate(visitors, enrolled);

      return {
        name: channelName,
        pengunjung: visitors,
        daftar: daftar,
        test: test,
        daftar_ulang: daftarUlang,
        berkuliah: enrolled,
        conversion_rate: Number(formatConversionRate(conversionRate)),
        drop_off: visitors > 0 ? Number(formatConversionRate(100 - conversionRate)) : 0,
        progression_rates: {},
        attrition_rates: {},
        ranking: index + 1,
        status: visitors === 0 ? "No Data" : conversionRate >= 5 ? "Stable" : "Alert"
      };
    });
  } else if (channel === "all") {
    if (hasPerChannelFunnel && !perChannelFunnelHasData) {
      console.warn("Monthly per-channel funnel columns exist but contain zero data.");
    }

    sources = channelEntries.map(function ([channelName, trafficKey], index) {
      const visitors = Number(latestMonth[trafficKey] || 0);
      const daftar = Number(getMonthlyChannelStageValue(latestMonth, trafficKey, "daftar") || 0);
      const test = Number(getMonthlyChannelStageValue(latestMonth, trafficKey, "test") || 0);
      const daftarUlang = Number(
        getMonthlyChannelStageValue(latestMonth, trafficKey, "daftar_ulang") || 0
      );
      const enrolled = Number(
        getMonthlyChannelStageValue(latestMonth, trafficKey, "berkuliah") || 0
      );
      const conversionRate = calculateConversionRate(visitors, enrolled);

      return {
        name: channelName,
        pengunjung: visitors,
        daftar: daftar,
        test: test,
        daftar_ulang: daftarUlang,
        berkuliah: enrolled,
        conversion_rate: Number(formatConversionRate(conversionRate)),
        drop_off: visitors > 0 ? Number(formatConversionRate(100 - conversionRate)) : 0,
        progression_rates: {},
        attrition_rates: {},
        ranking: index + 1,
        status: visitors === 0 ? "No Data" : conversionRate >= 5 ? "Stable" : "Alert"
      };
    });
  } else {
    const [channelName, trafficKey] = channelEntries[0];
    const visitors = Number(latestMonth[trafficKey] || 0);

    if (hasPerChannelFunnel && !perChannelFunnelHasData) {
      console.warn("Monthly per-channel funnel columns exist but contain zero data.");
    } else {
      console.warn(
        `Supabase: funnel bulanan per channel ${channelName} belum tersedia. Tambahkan kolom ${trafficKey}_daftar, ${trafficKey}_test, ${trafficKey}_daftar_ulang, dan ${trafficKey}_berkuliah.`
      );
    }

    sources = [{
      name: channelName,
      pengunjung: visitors,
      daftar: 0,
      test: 0,
      daftar_ulang: 0,
      berkuliah: 0,
      conversion_rate: 0,
      drop_off: visitors > 0 ? 100 : 0,
      progression_rates: {},
      attrition_rates: {},
      ranking: 1,
      status: visitors > 0 ? "Stable" : "No Data"
    }];
  }

  let summary = sources.reduce(function (totals, source) {
    totals.total_pengunjung += Number(source.pengunjung || 0);
    totals.total_daftar += Number(source.daftar || 0);
    totals.total_test += Number(source.test || 0);
    totals.total_daftar_ulang += Number(source.daftar_ulang || 0);
    totals.total_berkuliah += Number(source.berkuliah || 0);
    return totals;
  }, {
    total_pengunjung: 0,
    total_daftar: 0,
    total_test: 0,
    total_daftar_ulang: 0,
    total_berkuliah: 0
  });

  if (channel === "all") {
    const detailSummary = summary;

    summary = {
      total_pengunjung: Object.values(CHANNEL_TRAFFIC_KEYS).reduce(function (total, trafficKey) {
        return total + Number(latestMonth[trafficKey] || 0);
      }, 0),
      total_daftar: Number(latestMonth.daftar || 0),
      total_test: Number(latestMonth.test || 0),
      total_daftar_ulang: Number(latestMonth.daftar_ulang || 0),
      total_berkuliah: Number(latestMonth.berkuliah || 0)
    };

    if (
      hasPerChannelFunnel
      && perChannelFunnelHasData
      && (
        detailSummary.total_daftar !== summary.total_daftar
        || detailSummary.total_test !== summary.total_test
        || detailSummary.total_daftar_ulang !== summary.total_daftar_ulang
        || detailSummary.total_berkuliah !== summary.total_berkuliah
      )
    ) {
      console.warn("Monthly channel detail totals do not match monthly total columns.", {
        detailSummary: detailSummary,
        monthlySummary: summary
      });
    }
  }

  return {
    range: "month",
    channel: channel,
    sources: sources,
    summary: summary,
    conversion_rate: calculateConversionRate(
      summary.total_pengunjung,
      summary.total_berkuliah
    ),
    source: "monthly_channel_traffic"
  };
}

function validateFunnelOrder(label, metrics) {
  const values = [
    Number(metrics.pengunjung ?? metrics.total_pengunjung ?? 0),
    Number(metrics.daftar ?? metrics.total_daftar ?? 0),
    Number(metrics.test ?? metrics.total_test ?? 0),
    Number(metrics.daftar_ulang ?? metrics.total_daftar_ulang ?? 0),
    Number(metrics.berkuliah ?? metrics.total_berkuliah ?? 0)
  ];
  const isValid = values.every(function (value, index) {
    return index === 0 || values[index - 1] >= value;
  });

  if (!isValid) {
    console.warn(`Invalid funnel order for ${label}.`, {
      pengunjung: values[0],
      daftar: values[1],
      test: values[2],
      daftar_ulang: values[3],
      berkuliah: values[4]
    });
  }
}

function recalculateMetricsFromChannelRows(metrics) {
  const channelRows = (Array.isArray(metrics.sources) ? metrics.sources : []).map(function (source) {
    const visitors = Number(source.pengunjung || 0);
    const enrolled = Number(source.berkuliah || 0);
    const conversionRate = calculateConversionRate(visitors, enrolled);

    return {
      ...source,
      pengunjung: visitors,
      daftar: Number(source.daftar || 0),
      test: Number(source.test || 0),
      daftar_ulang: Number(source.daftar_ulang || 0),
      berkuliah: enrolled,
      conversion_rate: Number(formatConversionRate(conversionRate)),
      drop_off: visitors > 0 ? Number(formatConversionRate(100 - conversionRate)) : 0
    };
  });
  const totals = channelRows.reduce(function (result, row) {
    result.total_pengunjung += row.pengunjung;
    result.total_daftar += row.daftar;
    result.total_test += row.test;
    result.total_daftar_ulang += row.daftar_ulang;
    result.total_berkuliah += row.berkuliah;

    return result;
  }, {
    total_pengunjung: 0,
    total_daftar: 0,
    total_test: 0,
    total_daftar_ulang: 0,
    total_berkuliah: 0
  });

  totals.total_conversion_rate = calculateConversionRate(
    totals.total_pengunjung,
    totals.total_berkuliah
  );

  console.log("CHANNEL ROWS", channelRows);
  console.log("TOTAL RECALCULATED", totals);

  return {
    ...metrics,
    sources: channelRows,
    summary: totals,
    conversion_rate: totals.total_conversion_rate
  };
}

function getMetricsByRangeAndChannel(range = currentDateRange, channel = currentChannel) {
  let metrics;

  if (range === "month" || range === "30") {
    metrics = getAggregatedMonthlyData(channel);
  } else if (range === "year") {
    metrics = getAggregatedYearlyData(channel);
  } else {
    metrics = getAggregatedDailyData("7", channel);
  }

  metrics = recalculateMetricsFromChannelRows(metrics);

  metrics.sources.forEach(function (source) {
    validateFunnelOrder(`${metrics.source}:${source.name}`, source);
  });
  validateFunnelOrder(`${metrics.source}:summary`, metrics.summary);

  console.log("METRICS SOURCE", {
    range: range,
    channel: channel,
    sourceTable: metrics.source,
    metrics: metrics
  });

  return metrics;
}

/* ================= FILTERED DATA ================= */
function getFilteredSources() {
  return getMetricsByRangeAndChannel(currentDateRange, currentChannel).sources;
}

function getFilteredSummary() {
  return getMetricsByRangeAndChannel(currentDateRange, currentChannel).summary;
}

function getDateRangeLabel() {
  if (currentDateRange === "month" || currentDateRange === "30") return "Bulan Ini";
  if (currentDateRange === "year") return "Tahun Ini";
  return "7 Hari Terakhir";
}

function getChannelTrafficTitle() {
  if (currentDateRange === "month" || currentDateRange === "30") {
    return "Traffic Channel Bulan Ini";
  }
  if (currentDateRange === "year") return "Traffic Channel Bulanan";
  return "Traffic Channel 7 Hari Terakhir";
}

function formatAnimatedNumber(value, format, decimals) {
  if (format === "percent") {
    return `${Number(value).toFixed(decimals)}%`;
  }

  if (format === "decimal") {
    return Number(value).toFixed(decimals);
  }

  return Math.round(Number(value)).toLocaleString("id-ID");
}

function formatConversionRate(value) {
  const numericValue = Number(value);

  return Number.isFinite(numericValue) ? numericValue.toFixed(2) : "0.00";
}

function calculateConversionRate(visitors, enrolled) {
  const visitorCount = Number(visitors || 0);
  const enrolledCount = Number(enrolled || 0);

  return visitorCount === 0 ? 0 : (enrolledCount / visitorCount) * 100;
}

function animateNumber(element, targetValue, options = {}) {
  const duration = options.duration || 900;
  const format = options.format || "int";
  const decimals = Number(options.decimals || 0);
  const target = Number(targetValue);
  const startTime = performance.now();

  if (!Number.isFinite(target)) return;

  function updateFrame(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const easedProgress = 1 - Math.pow(1 - progress, 4);
    const currentValue = target * easedProgress;

    element.textContent = formatAnimatedNumber(currentValue, format, decimals);

    if (progress < 1) {
      requestAnimationFrame(updateFrame);
    } else {
      element.textContent = formatAnimatedNumber(target, format, decimals);
    }
  }

  element.textContent = formatAnimatedNumber(0, format, decimals);
  requestAnimationFrame(updateFrame);
}

function animateCountUps() {
  document.querySelectorAll("[data-count-up]").forEach(function (element) {
    animateNumber(element, element.dataset.value, {
      format: element.dataset.format || "int",
      decimals: element.dataset.decimals || 0,
      duration: 900
    });
  });
}

function animateProgressBars() {
  document.querySelectorAll(".bar-fill[data-width]").forEach(function (bar) {
    bar.style.width = "0%";

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        bar.style.width = `${bar.dataset.width}%`;
      });
    });
  });
}

function runDashboardAnimations() {
  animateCountUps();
  animateProgressBars();
}

function getReportExportMarkup() {
  return `
    <div class="report-export">
      <button class="auth-button report-btn" type="button" data-report-toggle>
        Unduh Laporan Lengkap
      </button>

      <div class="export-menu" hidden>
        <button type="button" data-export-type="pdf">Unduh PDF</button>
        <button type="button" data-export-type="csv">Unduh Excel/CSV</button>
        <button type="button" data-export-type="json">Unduh JSON</button>
      </div>
    </div>
  `;
}

function renderEmptyState() {
  app.innerHTML = `
    <section class="empty-state">
      <h2>Data tidak ditemukan</h2>
      <p>Coba ubah filter channel, rentang tanggal, atau keyword pencarian.</p>
    </section>
  `;
}

/* ================= PAGE RENDER ================= */
function renderPage(page) {
  if (ADMIN_ONLY_PAGES.includes(page) && currentUserRole !== "admin") {
    page = "home";
    setActiveMenu("home");
  }

  currentPage = page;

  if (monthlyChart) {
    monthlyChart.destroy();
    monthlyChart = null;
  }

  const isAnalyticsPage = ANALYTICS_PAGES.includes(page) && currentUserRole === "admin";
  if (analyticsFilterGroup) {
    analyticsFilterGroup.classList.toggle("hidden", !isAnalyticsPage);
  }

  if (isAnalyticsPage && !appData) {
    fetchEduFunnelData(page);
    return;
  }

  if (page === "home") renderHomeDashboard();
  if (page === "about") {
    renderAboutScholarship();
    setupSmoothAnchorLinks();
  }
  if (page === "registration") {
    renderScholarshipRegistration();
    restoreRegistrationFormState();
  }
  if (page === "faq") renderScholarshipFAQ();
  if (page === "results") {
    if (window.EduLabParticipantResults && typeof window.EduLabParticipantResults.render === "function") {
      window.EduLabParticipantResults.render();
    }
  }
  if (page === "usability") {
    if (window.EduLabUsabilityEvaluation && typeof window.EduLabUsabilityEvaluation.render === "function") {
      window.EduLabUsabilityEvaluation.render();
    }
  }
  if (page === "scholarship_review" && currentUserRole === "admin") {
    if (window.EduLabScholarshipReview && typeof window.EduLabScholarshipReview.render === "function") {
      window.EduLabScholarshipReview.render();
    }
  }

  if (isAnalyticsPage) {
    if (page === "overview") renderOverview();
    if (page === "channel") renderChannelAnalysis();
    if (page === "funnel") renderFunnelDepth();
    if (page === "table") renderDataTable();
    // Bimbel context: terminologi disesuaikan (Diterima = siswa yang diterima bimbel)

    runDashboardAnimations();
    setupReportExport();
  }

  triggerElementEntrance(app, "view-transition-enter");
  setupScrollRevealAnimations();
}

/* ================= HOME DASHBOARD (SETELAH LOGIN) ================= */
function renderHomeDashboard() {
  const displayName = escapeHtml(getCurrentUserDisplayName());
  const roleLabel = currentUserRole === "admin" ? "Administrator" : "Calon Peserta Beasiswa";

  app.innerHTML = `
    <div class="sch-stack">
      <section class="page-title">
        <p>HOME DASHBOARD • ${roleLabel.toUpperCase()}</p>
        <h1>Selamat Datang, ${displayName}</h1>
        <span>Portal resmi pendaftaran dan seleksi <strong>Beasiswa EduLab 2026</strong> untuk mahasiswa perguruan tinggi.</span>
      </section>

      <section class="summary">
        <div class="summary-card">
          <h3>Program Aktif</h3>
          <p>Beasiswa EduLab 2026</p>
        </div>

        <div class="summary-card">
          <h3>Sasaran Peserta</h3>
          <p>Mahasiswa Perguruan Tinggi</p>
        </div>

        <div class="summary-card">
          <h3>Status Program</h3>
          <p>Aktif</p>
        </div>
      </section>

      <section class="dashboard-grid">
        <article class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Ringkasan Program</span>
            <span class="badge draft">Status Konfigurasi: Draft</span>
          </div>
          <h3>Tentang Beasiswa EduLab 2026</h3>
          <p>
            <strong>Beasiswa EduLab 2026</strong> merupakan program dukungan pendidikan bagi mahasiswa
            perguruan tinggi yang menyeleksi peserta secara objektif berdasarkan kondisi ekonomi
            (40%), prestasi akademik (30%), prestasi nonakademik (15%), dan motivasi belajar (15%).
          </p>
          <p>
            Melalui dashboard ini, Anda dapat mempelajari rincian persyaratan pada menu
            <strong>Tentang Beasiswa</strong>, mengisi formulir aplikasi beserta kelengkapan dokumen pada menu
            <strong>Pendaftaran</strong>, memantau keputusan pengumuman pada menu <strong>Hasil Seleksi</strong>,
            serta membaca panduan lengkap pada menu <strong>FAQ</strong>.
          </p>

          <div class="wl-actions" style="margin-top: 22px;">
            <button type="button" class="wl-btn-primary" data-nav-target="registration">
              Mulai Pendaftaran Beasiswa &rarr;
            </button>
            <button type="button" class="wl-btn-secondary" data-nav-target="results">
              Lihat Hasil Seleksi
            </button>
            <button type="button" class="wl-btn-secondary" data-nav-target="usability">
              Evaluasi Usability &amp; Feedback
            </button>
            <button type="button" class="wl-btn-secondary" data-nav-target="about">
              Pelajari Tentang Beasiswa
            </button>
            <button type="button" class="wl-btn-ghost" data-nav-target="faq">
              Lihat FAQ
            </button>
          </div>
        </article>

        <aside class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Informasi Penting &amp; Pengumuman</span>
          </div>
          <h3>Pemberitahuan Sistem</h3>
          <ul class="wl-check-list">
            <li>
              <strong>Status Pembukaan Program:</strong> Konfigurasi Beasiswa EduLab 2026 pada database saat ini berstatus <code>draft</code>. Jadwal resmi dan kuota mengacu pada ketetapan panitia.
            </li>
            <li>
              <strong>Persiapan Berkas:</strong> Siapkan pindaian KTP, Kartu Keluarga (KK), Bukti Penghasilan Orang Tua/Wali, Transkrip/Nilai Akademik, serta Sertifikat Prestasi (opsional).
            </li>
            <li>
              <strong>Kerahasiaan Hasil Seleksi:</strong> Pengumuman hasil akhir hanya ditampilkan pada akun masing-masing peserta yang berhak setelah dipublikasikan oleh admin.
            </li>
          </ul>
        </aside>
      </section>
    </div>
  `;

  app.querySelectorAll("[data-nav-target]").forEach(function (button) {
    button.onclick = function () {
      navigateToDashboardPage(button.dataset.navTarget);
    };
  });
}

/* ================= TENTANG BEASISWA (GABUNGAN 1 HALAMAN) ================= */
function renderAboutScholarship() {
  app.innerHTML = `
    <div class="sch-stack">
      <section class="page-title">
        <p>INFORMASI LENGKAP PROGRAM</p>
        <h1>Tentang Beasiswa EduLab 2026</h1>
        <span>Seluruh informasi deskripsi program, benefit, persyaratan peserta, dokumen persyaratan, kriteria penilaian, dan timeline seleksi dalam satu halaman terpadu.</span>
      </section>

      <nav class="sch-anchor-bar" aria-label="Sub-navigasi Tentang Beasiswa">
        <a href="#subDeskripsi">Deskripsi Program</a>
        <a href="#subBenefit">Benefit Program</a>
        <a href="#subPersyaratan">Persyaratan Peserta</a>
        <a href="#subDokumen">Dokumen Persyaratan</a>
        <a href="#subKriteria">Kriteria Penilaian</a>
        <a href="#subTimeline">Timeline Seleksi</a>
      </nav>

      <!-- 1. DESKRIPSI BEASISWA EDULAB 2026 -->
      <section id="subDeskripsi" class="wl-section" aria-labelledby="aboutDescTitle">
        <div class="wl-section-header">
          <p class="wl-eyebrow">01 • DESKRIPSI PROGRAM</p>
          <h2 id="aboutDescTitle">Deskripsi Beasiswa EduLab 2026</h2>
          <span>Program beasiswa utama (singleton program) yang dikelola secara terpusat melalui platform EduLab.</span>
        </div>

        <div class="wl-grid-2">
          <article class="wl-glass-card">
            <div class="wl-card-top">
              <span class="wl-tag">Identitas Program</span>
              <span class="badge draft">Status: Draft</span>
            </div>
            <h3>Beasiswa EduLab 2026</h3>
            <p>
              <strong>Beasiswa EduLab 2026</strong> dirancang untuk mendukung mahasiswa perguruan tinggi
              agar dapat fokus mengembangkan potensi akademik maupun nonakademik. Seluruh proses mulai
              dari pengisian formulir aplikasi, pengunggahan dokumen persyaratan, verifikasi, penilaian,
              hingga pengumuman hasil seleksi dilakukan secara daring di portal ini.
            </p>
            <ul class="wl-meta-list">
              <li><span>Nama Program:</span> <strong>Beasiswa EduLab 2026</strong></li>
              <li><span>Sasaran Peserta:</span> <strong>Mahasiswa Perguruan Tinggi</strong></li>
              <li><span>Kuota Penerima:</span> <strong>[Placeholder — Menunggu ketetapan resmi panitia]</strong></li>
              <li><span>Jadwal &amp; Periode:</span> <strong>Tahun 2026 [Placeholder — Tanggal resmi belum ditentukan]</strong></li>
            </ul>
          </article>

          <article class="wl-glass-card">
            <div class="wl-card-top">
              <span class="wl-tag">Alur Status Aplikasi</span>
              <span class="wl-tag-subtle">7 Status Resmi</span>
            </div>
            <h3>Tahapan Status Pendaftaran</h3>
            <p>
              Setiap aplikasi pendaftaran melewati tahapan status terstruktur berikut di dalam sistem:
            </p>
            <div class="wl-status-pills" aria-label="Tahapan status pendaftaran">
              <span class="wl-status-step">1. Draft</span>
              <span class="wl-status-step">2. Submitted</span>
              <span class="wl-status-step">3. Under Review</span>
              <span class="wl-status-step">4. Revision Required</span>
              <span class="wl-status-step">5. Verified</span>
              <span class="wl-status-step">6. Selected / Rejected</span>
            </div>
            <p class="wl-note">
              Hasil akhir seleksi hanya dapat diakses oleh pengguna terautentikasi yang berhak setelah
              panitia mempublikasikan pengumuman resmi.
            </p>
          </article>
        </div>
      </section>

      <!-- 2. BENEFIT PROGRAM -->
      <section id="subBenefit" class="wl-section" aria-labelledby="aboutBenefitTitle">
        <div class="wl-section-header">
          <p class="wl-eyebrow">02 • MANFAAT BEASISWA</p>
          <h2 id="aboutBenefitTitle">Benefit Program</h2>
          <span>Komponen manfaat bagi penerima terpilih Beasiswa EduLab 2026.</span>
        </div>

        <div class="wl-placeholder-banner">
          <strong>Catatan Informasi Resmi:</strong> Rincian nominal bantuan biaya pendidikan, durasi semester, dan skema pendampingan sedang dalam tahap finalisasi (status program: <code>draft</code>). Bagian bertanda <em>[Placeholder]</em> akan diperbarui sesuai ketetapan resmi penyelenggara.
        </div>

        <div class="wl-grid-3">
          <article class="wl-glass-card">
            <span class="wl-tag">Benefit 01</span>
            <h3>Dukungan Biaya Pendidikan</h3>
            <p>Bantuan dana pendidikan bagi mahasiswa penerima Beasiswa EduLab 2026.</p>
            <div class="wl-placeholder-box">
              [Placeholder — Nominal, skema penyaluran, dan jumlah semester yang ditanggung belum ditentukan]
            </div>
          </article>

          <article class="wl-glass-card">
            <span class="wl-tag">Benefit 02</span>
            <h3>Pengembangan Kapasitas Akademik</h3>
            <p>Fasilitas pendukung untuk menunjang capaian akademik dan motivasi belajar penerima beasiswa.</p>
            <div class="wl-placeholder-box">
              [Placeholder — Rincian program pembinaan atau kurikulum pendamping belum ditentukan]
            </div>
          </article>

          <article class="wl-glass-card">
            <span class="wl-tag">Benefit 03</span>
            <h3>Jejaring &amp; Evaluasi Berkala</h3>
            <p>Pemantauan perkembangan studi dan komunitas penerima Beasiswa EduLab 2026.</p>
            <div class="wl-placeholder-box">
              [Placeholder — Ketentuan kewajiban penerima dan jadwal evaluasi berkala belum ditentukan]
            </div>
          </article>
        </div>
      </section>

      <!-- 3. PERSYARATAN PESERTA & 4. DOKUMEN PERSYARATAN -->
      <section id="subPersyaratan" class="wl-section" aria-labelledby="aboutSyaratTitle">
        <div class="wl-section-header">
          <p class="wl-eyebrow">03 &amp; 04 • KUALIFIKASI &amp; BERKAS</p>
          <h2 id="aboutSyaratTitle">Persyaratan Peserta &amp; Dokumen Persyaratan</h2>
          <span>Ketentuan umum peserta, parameter administratif, serta daftar dokumen yang wajib disiapkan.</span>
        </div>

        <div class="wl-grid-2">
          <article class="wl-glass-card">
            <div class="wl-card-top">
              <span class="wl-tag">Persyaratan Peserta</span>
            </div>
            <h3>Ketentuan Umum &amp; Parameter Khusus</h3>
            <ul class="wl-check-list">
              <li>Merupakan <strong>Mahasiswa Perguruan Tinggi</strong> sesuai sasaran program Beasiswa EduLab 2026.</li>
              <li>Melengkapi biodata pribadi, informasi kontak, data pendidikan, dan kondisi ekonomi keluarga secara benar.</li>
              <li>Mengisi riwayat prestasi, esai motivasi belajar, tujuan pendidikan, dan rencana pemanfaatan beasiswa.</li>
              <li>Mengunggah seluruh dokumen persyaratan wajib yang ditentukan.</li>
            </ul>
            <ul class="wl-meta-list">
              <li><span>Batas Semester / Jenjang:</span> <strong>[Placeholder — Menunggu ketetapan resmi]</strong></li>
              <li><span>Standar IPK Minimum:</span> <strong>[Placeholder — Menunggu ketetapan resmi]</strong></li>
              <li><span>Batas Penghasilan Orang Tua/Wali:</span> <strong>[Placeholder — Menunggu ketetapan resmi]</strong></li>
            </ul>
          </article>

          <article id="subDokumen" class="wl-glass-card">
            <div class="wl-card-top">
              <span class="wl-tag">Dokumen Persyaratan</span>
              <span class="wl-tag-subtle">5 Kategori Berkas</span>
            </div>
            <h3>Dokumen yang Diperlukan</h3>
            <ul class="wl-doc-list">
              <li>
                <div class="wl-doc-badge">Wajib</div>
                <div>
                  <strong>Kartu Tanda Penduduk (KTP)</strong>
                  <span>Identitas resmi calon peserta beasiswa.</span>
                </div>
              </li>
              <li>
                <div class="wl-doc-badge">Wajib</div>
                <div>
                  <strong>Kartu Keluarga (KK)</strong>
                  <span>Dokumen susunan dan tanggungan anggota keluarga.</span>
                </div>
              </li>
              <li>
                <div class="wl-doc-badge">Wajib</div>
                <div>
                  <strong>Bukti Penghasilan Orang Tua / Wali</strong>
                  <span>Slip gaji, surat keterangan penghasilan, atau dokumen pendukung kondisi ekonomi.</span>
                </div>
              </li>
              <li>
                <div class="wl-doc-badge">Wajib</div>
                <div>
                  <strong>Transkrip atau Nilai Akademik</strong>
                  <span>Dokumen resmi pencapaian nilai akademik di perguruan tinggi.</span>
                </div>
              </li>
              <li>
                <div class="wl-doc-badge optional">Opsional</div>
                <div>
                  <strong>Sertifikat Prestasi</strong>
                  <span>Bukti pendukung prestasi akademik maupun nonakademik (jika tersedia).</span>
                </div>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <!-- 5. KRITERIA PENILAIAN -->
      <section id="subKriteria" class="wl-section" aria-labelledby="aboutKriteriaTitle">
        <div class="wl-section-header">
          <p class="wl-eyebrow">05 • KOMPOSISI SKORING RESMI</p>
          <h2 id="aboutKriteriaTitle">Kriteria Penilaian Seleksi</h2>
          <span>Bobot evaluasi mengacu langsung pada konfigurasi kriteria seleksi Beasiswa EduLab 2026 di database.</span>
        </div>

        <div class="wl-criteria-grid">
          <article class="wl-glass-card wl-criteria-card">
            <div class="wl-criteria-head">
              <span class="wl-tag">Kriteria 01</span>
              <strong class="wl-criteria-weight">40%</strong>
            </div>
            <h3>Kondisi Ekonomi</h3>
            <p>Evaluasi tingkat kebutuhan finansial berdasarkan data ekonomi keluarga, Kartu Keluarga, dan bukti penghasilan orang tua/wali.</p>
            <div class="bar-bg" aria-hidden="true">
              <div class="bar-fill" style="width: 40%"></div>
            </div>
          </article>

          <article class="wl-glass-card wl-criteria-card">
            <div class="wl-criteria-head">
              <span class="wl-tag">Kriteria 02</span>
              <strong class="wl-criteria-weight">30%</strong>
            </div>
            <h3>Prestasi Akademik</h3>
            <p>Evaluasi capaian akademik mahasiswa berdasarkan transkrip nilai akademik dan riwayat prestasi akademik.</p>
            <div class="bar-bg" aria-hidden="true">
              <div class="bar-fill" style="width: 30%"></div>
            </div>
          </article>

          <article class="wl-glass-card wl-criteria-card">
            <div class="wl-criteria-head">
              <span class="wl-tag">Kriteria 03</span>
              <strong class="wl-criteria-weight">15%</strong>
            </div>
            <h3>Prestasi Nonakademik</h3>
            <p>Evaluasi keaktifan organisasi, kepemimpinan, kompetisi, atau kontribusi nonakademik beserta sertifikat pendukung.</p>
            <div class="bar-bg" aria-hidden="true">
              <div class="bar-fill" style="width: 15%"></div>
            </div>
          </article>

          <article class="wl-glass-card wl-criteria-card">
            <div class="wl-criteria-head">
              <span class="wl-tag">Kriteria 04</span>
              <strong class="wl-criteria-weight">15%</strong>
            </div>
            <h3>Motivasi Belajar</h3>
            <p>Evaluasi kualitas esai motivasi belajar, kejelasan tujuan pendidikan, dan rencana pemanfaatan beasiswa.</p>
            <div class="bar-bg" aria-hidden="true">
              <div class="bar-fill" style="width: 15%"></div>
            </div>
          </article>
        </div>
      </section>

      <!-- 6. TIMELINE PENDAFTARAN DAN SELEKSI -->
      <section id="subTimeline" class="wl-section" aria-labelledby="aboutTimelineTitle">
        <div class="wl-section-header">
          <p class="wl-eyebrow">06 • JADWAL PELAKSANAAN</p>
          <h2 id="aboutTimelineTitle">Timeline Pendaftaran dan Seleksi</h2>
          <span>Tahapan seleksi mengikuti alur status aplikasi Beasiswa EduLab 2026. Tanggal pelaksanaan memakai placeholder hingga jadwal resmi diterbitkan.</span>
        </div>

        <div class="wl-timeline">
          <div class="wl-timeline-item">
            <div class="wl-timeline-marker">01</div>
            <div class="wl-glass-card wl-timeline-card">
              <div class="wl-card-top">
                <span class="wl-tag">Tahap 1 — Registrasi &amp; Pengiriman Aplikasi</span>
                <span class="wl-date-placeholder">[Tanggal: Placeholder / Belum Ditentukan]</span>
              </div>
              <h3>Pengisian Formulir Pendaftaran &amp; Unggah Dokumen</h3>
              <p>Peserta mengisi formulir pendaftaran (status <code>draft</code>), melengkapi dokumen persyaratan, dan mengirimkan pendaftaran (status <code>submitted</code>).</p>
            </div>
          </div>

          <div class="wl-timeline-item">
            <div class="wl-timeline-marker">02</div>
            <div class="wl-glass-card wl-timeline-card">
              <div class="wl-card-top">
                <span class="wl-tag">Tahap 2 — Pemeriksaan &amp; Revisi Berkas</span>
                <span class="wl-date-placeholder">[Tanggal: Placeholder / Belum Ditentukan]</span>
              </div>
              <h3>Verifikasi Administrasi &amp; Dokumen</h3>
              <p>Admin memeriksa biodata dan dokumen (<code>under_review</code>), memberikan catatan apabila perlu perbaikan (<code>revision_required</code>), hingga berkas dinyatakan terverifikasi (<code>verified</code>).</p>
            </div>
          </div>

          <div class="wl-timeline-item">
            <div class="wl-timeline-marker">03</div>
            <div class="wl-glass-card wl-timeline-card">
              <div class="wl-card-top">
                <span class="wl-tag">Tahap 3 — Evaluasi &amp; Skoring</span>
                <span class="wl-date-placeholder">[Tanggal: Placeholder / Belum Ditentukan]</span>
              </div>
              <h3>Penilaian Berbobot 4 Kriteria</h3>
              <p>Penilaian terstruktur pada aspek Kondisi Ekonomi (40%), Prestasi Akademik (30%), Prestasi Nonakademik (15%), dan Motivasi Belajar (15%).</p>
            </div>
          </div>

          <div class="wl-timeline-item">
            <div class="wl-timeline-marker">04</div>
            <div class="wl-glass-card wl-timeline-card">
              <div class="wl-card-top">
                <span class="wl-tag">Tahap 4 — Penetapan &amp; Publikasi</span>
                <span class="wl-date-placeholder">[Tanggal: Placeholder / Belum Ditentukan]</span>
              </div>
              <h3>Pengumuman Hasil Seleksi</h3>
              <p>Penetapan hasil akhir (<code>selected</code> / <code>rejected</code>) dan publikasi hasil seleksi kepada peserta yang berhak.</p>
            </div>
          </div>
        </div>
      </section>

      <section class="wl-glass-card wl-cta-card">
        <div class="wl-cta-content">
          <p class="wl-eyebrow">LANJUTKAN PENDAFTARAN</p>
          <h2>Sudah Memahami Seluruh Ketentuan Program?</h2>
          <p>Silakan buka halaman Pendaftaran untuk mulai melengkapi formulir aplikasi dan dokumen persyaratan Beasiswa EduLab 2026.</p>
        </div>
        <div class="wl-actions">
          <button type="button" class="wl-btn-primary" data-nav-target="registration">
            Buka Formulir Pendaftaran &rarr;
          </button>
        </div>
      </section>
    </div>
  `;

  app.querySelectorAll("[data-nav-target]").forEach(function (button) {
    button.onclick = function () {
      navigateToDashboardPage(button.dataset.navTarget);
    };
  });
}

/* ================= PENDAFTARAN BEASISWA (TERHUBUNG KE SUPABASE) ================= */
function generateRegistrationNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `EDULAB-2026-${y}${m}${d}-${rand}`;
}

async function resolveStorageBucketForUpload(client) {
  try {
    const { data: buckets } = await client.storage.listBuckets();
    if (Array.isArray(buckets) && buckets.length > 0) {
      const preferred = buckets.find(function (b) {
        return /doc|application|scholarship|edulab/i.test(b.id || b.name || "");
      });
      return (preferred && (preferred.id || preferred.name)) || (buckets[0].id || buckets[0].name);
    }
  } catch (e) {
    // Abaikan jika listBuckets dibatasi oleh RLS
  }
  return "application-documents";
}

async function renderScholarshipRegistration() {
  const userEmail = currentUser && currentUser.email ? escapeHtml(currentUser.email) : "";
  const userName = escapeHtml(getCurrentUserDisplayName());

  app.innerHTML = `
    <div class="sch-stack">
      <section class="page-title">
        <p>FORMULIR APLIKASI PESERTA</p>
        <h1>Pendaftaran Beasiswa EduLab 2026</h1>
        <span>Lengkapi seluruh bagian formulir dan dokumen persyaratan di bawah ini. Data Anda tersimpan langsung ke sistem database Beasiswa EduLab 2026.</span>
      </section>

      <div id="regExistingStatusBanner" class="wl-note">
        Sedang memeriksa data pendaftaran Anda di database Supabase...
      </div>

      <form id="scholarshipRegistrationForm" class="sch-stack">
        <!-- 1. DATA PRIBADI DAN KONTAK -->
        <section class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Bagian 01</span>
            <span class="wl-tag-subtle">Biodata &amp; Kontak (applicant_details)</span>
          </div>
          <h3>Data Pribadi dan Kontak</h3>
          <div class="sch-form-grid">
            <div class="sch-field">
              <label for="regFullName">Nama Lengkap (Sesuai KTP)</label>
              <input type="text" id="regFullName" value="${userName}" placeholder="Masukkan nama lengkap" required />
            </div>
            <div class="sch-field">
              <label for="regNik">Nomor Induk Kependudukan (NIK)</label>
              <input type="text" id="regNik" maxlength="16" placeholder="16 digit NIK KTP" required />
            </div>
            <div class="sch-field">
              <label for="regBirthDate">Tanggal Lahir</label>
              <input type="date" id="regBirthDate" required />
            </div>
            <div class="sch-field">
              <label for="regGender">Jenis Kelamin</label>
              <select id="regGender" required>
                <option value="">Pilih Jenis Kelamin</option>
                <option value="Laki-laki">Laki-laki</option>
                <option value="Perempuan">Perempuan</option>
              </select>
            </div>
            <div class="sch-field">
              <label for="regPhone">Nomor Telepon / WhatsApp Aktif</label>
              <input type="tel" id="regPhone" placeholder="08xxxxxxxxxx" required />
            </div>
            <div class="sch-field">
              <label for="regEmailReadonly">Alamat Email Akun</label>
              <input type="email" id="regEmailReadonly" value="${userEmail}" placeholder="nama@email.com" readonly />
            </div>
            <div class="sch-field full">
              <label for="regAddress">Alamat Lengkap Domisili</label>
              <textarea id="regAddress" placeholder="Tulis alamat lengkap beserta kota/kabupaten tempat tinggal saat ini" required></textarea>
            </div>
          </div>
        </section>

        <!-- 2. INFORMASI PENDIDIKAN -->
        <section class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Bagian 02</span>
            <span class="wl-tag-subtle">Akademik Perguruan Tinggi</span>
          </div>
          <h3>Informasi Pendidikan</h3>
          <div class="sch-form-grid">
            <div class="sch-field">
              <label for="regDegreeLevel">Jenjang Pendidikan</label>
              <select id="regDegreeLevel" required>
                <option value="">Pilih Jenjang</option>
                <option value="D3">Diploma (D3)</option>
                <option value="D4">Sarjana Terapan (D4)</option>
                <option value="S1">Sarjana (S1)</option>
              </select>
            </div>
            <div class="sch-field">
              <label for="regUniversity">Nama Perguruan Tinggi</label>
              <input type="text" id="regUniversity" placeholder="Masukkan nama universitas / institut / politeknik" required />
            </div>
            <div class="sch-field">
              <label for="regFacultyMajor">Program Studi / Jurusan</label>
              <input type="text" id="regFacultyMajor" placeholder="Contoh: Teknik Informatika" required />
            </div>
            <div class="sch-field">
              <label for="regGpa">Indeks Prestasi Kumulatif (IPK / Nilai)</label>
              <input type="number" id="regGpa" min="0" max="4" step="0.01" placeholder="Contoh: 3.65" required />
            </div>
            <div class="sch-field">
              <label for="regNim">Nomor Induk Mahasiswa (NIM / NPM — Opsional)</label>
              <input type="text" id="regNim" placeholder="Masukkan NIM / NPM" />
            </div>
            <div class="sch-field">
              <label for="regSemester">Semester Saat Ini (Opsional)</label>
              <input type="number" id="regSemester" min="1" max="14" placeholder="Contoh: 3" />
            </div>
          </div>
        </section>

        <!-- 3. KONDISI EKONOMI KELUARGA -->
        <section class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Bagian 03</span>
            <span class="wl-tag-subtle">Bobot Penilaian: 40%</span>
          </div>
          <h3>Kondisi Ekonomi Keluarga</h3>
          <div class="sch-form-grid">
            <div class="sch-field">
              <label for="regParentIncome">Penghasilan Rumah Tangga per Bulan (Rp)</label>
              <input type="number" id="regParentIncome" min="0" step="50000" placeholder="Contoh: 2500000" required />
            </div>
            <div class="sch-field">
              <label for="regDependents">Jumlah Anggota Keluarga / Tanggungan (Orang)</label>
              <input type="number" id="regDependents" min="1" max="20" placeholder="Contoh: 4" required />
            </div>
            <div class="sch-field">
              <label for="regParentName">Nama Orang Tua / Wali (Opsional)</label>
              <input type="text" id="regParentName" placeholder="Nama ayah / ibu / wali" />
            </div>
            <div class="sch-field">
              <label for="regParentJob">Pekerjaan Orang Tua / Wali (Opsional)</label>
              <input type="text" id="regParentJob" placeholder="Masukkan pekerjaan utama" />
            </div>
          </div>
        </section>

        <!-- 4. PRESTASI & ESAI MOTIVASI -->
        <section class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Bagian 04</span>
            <span class="wl-tag-subtle">Bobot Penilaian: Akademik 30%, Nonakademik 15%, Motivasi 15%</span>
          </div>
          <h3>Esai Motivasi, Prestasi &amp; Rencana Studi</h3>
          <div class="sch-form-grid">
            <div class="sch-field full">
              <label for="regMotivationEssay">Esai Motivasi Belajar, Tujuan Pendidikan &amp; Rencana Pemanfaatan Beasiswa</label>
              <textarea id="regMotivationEssay" style="min-height:130px;" placeholder="Uraikan motivasi belajar Anda, kondisi yang melatarbelakangi pengajuan, prestasi akademik/nonakademik, tujuan pendidikan, serta rencana pemanfaatan Beasiswa EduLab 2026" required></textarea>
            </div>
            <div class="sch-field full">
              <label for="regAcademicAch">Ringkasan Prestasi Akademik &amp; Nonakademik (Opsional — akan disertakan ke dokumen esai)</label>
              <textarea id="regAcademicAch" placeholder="Tuliskan pencapaian akademik, pengalaman organisasi, kepemimpinan, atau kejuaraan yang pernah diraih"></textarea>
            </div>
          </div>
        </section>

        <!-- 5. KELENGKAPAN DOKUMEN PERSYARATAN -->
        <section class="wl-glass-card">
          <div class="wl-card-top">
            <span class="wl-tag">Bagian 05</span>
            <span class="wl-tag-subtle">Unggah 5 Berkas Persyaratan (application_documents)</span>
          </div>
          <h3>Kelengkapan Dokumen Persyaratan</h3>
          <p>Pilih berkas digital dalam format PDF, JPG, atau PNG. Dokumen yang Anda pilih akan dicatat ke tabel <code>application_documents</code> untuk diverifikasi oleh Admin di halaman <strong>Scholarship Review</strong>.</p>

          <div id="regSavedDocsSummary" class="wl-note hidden" style="margin-bottom:14px;"></div>

          <div class="wl-doc-list">
            <div class="sch-doc-upload-row">
              <div>
                <span class="wl-doc-badge">Wajib</span>
                <strong style="margin-top:6px;">1. Kartu Tanda Penduduk (KTP)</strong>
                <span>Format PDF/JPG/PNG</span>
              </div>
              <input type="file" id="docKtp" data-doc-type="ktp" accept=".pdf,.jpg,.jpeg,.png" />
            </div>

            <div class="sch-doc-upload-row">
              <div>
                <span class="wl-doc-badge">Wajib</span>
                <strong style="margin-top:6px;">2. Kartu Keluarga (KK)</strong>
                <span>Format PDF/JPG/PNG</span>
              </div>
              <input type="file" id="docKk" data-doc-type="kartu_keluarga" accept=".pdf,.jpg,.jpeg,.png" />
            </div>

            <div class="sch-doc-upload-row">
              <div>
                <span class="wl-doc-badge">Wajib</span>
                <strong style="margin-top:6px;">3. Bukti Penghasilan Orang Tua / Wali</strong>
                <span>Slip gaji atau surat keterangan penghasilan (PDF/JPG/PNG)</span>
              </div>
              <input type="file" id="docIncome" data-doc-type="bukti_penghasilan" accept=".pdf,.jpg,.jpeg,.png" />
            </div>

            <div class="sch-doc-upload-row">
              <div>
                <span class="wl-doc-badge">Wajib</span>
                <strong style="margin-top:6px;">4. Transkrip atau Nilai Akademik</strong>
                <span>Transkrip resmi perguruan tinggi (PDF/JPG/PNG)</span>
              </div>
              <input type="file" id="docTranscript" data-doc-type="transkrip_nilai" accept=".pdf,.jpg,.jpeg,.png" />
            </div>

            <div class="sch-doc-upload-row">
              <div>
                <span class="wl-doc-badge optional">Opsional</span>
                <strong style="margin-top:6px;">5. Sertifikat Prestasi (Jika Tersedia)</strong>
                <span>Sertifikat pendukung prestasi akademik/nonakademik (PDF/JPG/PNG)</span>
              </div>
              <input type="file" id="docCertificate" data-doc-type="sertifikat_prestasi" accept=".pdf,.jpg,.jpeg,.png" />
            </div>
          </div>

          <div id="registrationFeedback" class="wl-note hidden" style="margin-top: 18px;"></div>

          <div class="wl-actions" style="margin-top: 22px;">
            <button type="submit" class="wl-btn-primary" id="submitApplicationBtn">
              Simpan / Kirim Pendaftaran
            </button>
            <button type="button" class="wl-btn-secondary" id="saveDraftBtn">
              Simpan sebagai Draft
            </button>
            ${
              currentUserRole === "admin"
                ? `<button type="button" class="wl-btn-ghost" id="goToAdminReviewAfterSaveBtn">Buka Scholarship Review Admin &rarr;</button>`
                : ""
            }
          </div>
        </section>
      </form>
    </div>
  `;

  const regForm = document.getElementById("scholarshipRegistrationForm");
  const feedbackBox = document.getElementById("registrationFeedback");
  const statusBanner = document.getElementById("regExistingStatusBanner");
  const savedDocsBox = document.getElementById("regSavedDocsSummary");
  const submitBtn = document.getElementById("submitApplicationBtn");
  const saveDraftBtn = document.getElementById("saveDraftBtn");
  const goToReviewBtn = document.getElementById("goToAdminReviewAfterSaveBtn");

  if (goToReviewBtn) {
    goToReviewBtn.onclick = function () {
      navigateToDashboardPage("scholarship_review");
    };
  }

  let existingApplication = null;
  let existingDetail = null;
  let activeProgramId = null;

  function showFeedback(msg, isError = false) {
    if (!feedbackBox) return;
    feedbackBox.classList.remove("hidden");
    feedbackBox.style.borderLeftColor = isError ? "#B42318" : "#067647";
    feedbackBox.textContent = msg;
  }

  // 1. Load existing program, application, details, and documents for current user
  try {
    const client = createSupabaseClient();
    const user = currentUser || (await getCurrentSupabaseUser());

    const { data: progRow } = await client
      .from("scholarship_programs")
      .select("id, name, status")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (progRow && progRow.id) {
      activeProgramId = progRow.id;
    }

    if (user && user.id) {
      const { data: appRow } = await client
        .from("applications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (appRow) {
        existingApplication = appRow;
        if (statusBanner) {
          statusBanner.innerHTML =
            "<strong>Pengajuan Terdaftar di Database:</strong> Nomor Registrasi <code>" +
            escapeHtml(appRow.registration_number || appRow.id) +
            "</code> • Status saat ini: <strong style='text-transform:uppercase;'>" +
            escapeHtml(appRow.status) +
            "</strong>. Anda dapat memperbarui isian di bawah ini.";
        }

        const { data: detRow } = await client
          .from("applicant_details")
          .select("*")
          .eq("application_id", appRow.id)
          .maybeSingle();

        if (detRow) {
          existingDetail = detRow;
          const setVal = function (id, val) {
            const el = document.getElementById(id);
            if (el && val !== null && val !== undefined) el.value = val;
          };
          setVal("regFullName", detRow.full_name);
          setVal("regNik", detRow.national_id);
          setVal("regBirthDate", detRow.birth_date);
          setVal("regGender", detRow.gender);
          setVal("regPhone", detRow.phone);
          setVal("regAddress", detRow.address);
          setVal("regDegreeLevel", detRow.education_level);
          setVal("regUniversity", detRow.institution_name);
          setVal("regFacultyMajor", detRow.major);
          setVal("regGpa", detRow.grade_or_gpa);
          setVal("regParentIncome", detRow.household_income);
          setVal("regDependents", detRow.family_members_count);
          setVal("regMotivationEssay", detRow.motivation_essay);
        }

        const { data: existingDocs } = await client
          .from("application_documents")
          .select("*")
          .eq("application_id", appRow.id);

        if (Array.isArray(existingDocs) && existingDocs.length > 0 && savedDocsBox) {
          savedDocsBox.classList.remove("hidden");
          savedDocsBox.innerHTML =
            "<strong>Dokumen Tersimpan di Database (" +
            existingDocs.length +
            " berkas):</strong> " +
            existingDocs
              .map(function (d) {
                return escapeHtml(d.document_type) + " (" + escapeHtml(d.file_name) + " - " + escapeHtml(d.verification_status) + ")";
              })
              .join(", ");
        }
      } else if (statusBanner) {
        statusBanner.innerHTML =
          "<strong>Status Pendaftaran:</strong> Anda belum memiliki pengajuan tersimpan. Silakan isi formulir di bawah ini lalu klik <strong>Simpan sebagai Draft</strong> atau <strong>Simpan / Kirim Pendaftaran</strong>.";
      }
    }
  } catch (loadErr) {
    console.warn("Gagal memeriksa pengajuan existing:", loadErr);
    if (statusBanner) {
      statusBanner.textContent = "Siap menerima pengisian formulir pendaftaran Beasiswa EduLab 2026.";
    }
  }

  // 2. Save / Submit Handler connected to Supabase
  async function saveApplicationToSupabase(targetStatus) {
    const client = createSupabaseClient();
    const user = currentUser || (await getCurrentSupabaseUser());

    if (!user || !user.id) {
      showFeedback("Sesi login tidak ditemukan. Silakan login kembali.", true);
      return;
    }

    const fullName = document.getElementById("regFullName").value.trim();
    const nationalId = document.getElementById("regNik").value.trim();
    const birthDate = document.getElementById("regBirthDate").value;
    const gender = document.getElementById("regGender").value;
    const phone = document.getElementById("regPhone").value.trim();
    const address = document.getElementById("regAddress").value.trim();
    const educationLevel = document.getElementById("regDegreeLevel").value;
    const institutionName = document.getElementById("regUniversity").value.trim();
    const major = document.getElementById("regFacultyMajor").value.trim();
    const gpaRaw = document.getElementById("regGpa").value;
    const incomeRaw = document.getElementById("regParentIncome").value;
    const dependentsRaw = document.getElementById("regDependents").value;
    const essayBase = document.getElementById("regMotivationEssay").value.trim();
    const extraAch = document.getElementById("regAcademicAch").value.trim();
    const nimExtra = document.getElementById("regNim").value.trim();
    const semExtra = document.getElementById("regSemester").value.trim();

    if (targetStatus === "submitted") {
      if (!fullName || !nationalId || !birthDate || !gender || !phone || !address || !educationLevel || !institutionName || !major || gpaRaw === "" || incomeRaw === "" || dependentsRaw === "" || !essayBase) {
        showFeedback("Mohon lengkapi seluruh kolom wajib sebelum mengirim pendaftaran.", true);
        return;
      }
    }

    let composedEssay = essayBase;
    const extraNotes = [];
    if (nimExtra) extraNotes.push("NIM/NPM: " + nimExtra);
    if (semExtra) extraNotes.push("Semester: " + semExtra);
    if (extraAch) extraNotes.push("Prestasi & Pengalaman: " + extraAch);
    if (extraNotes.length > 0 && !composedEssay.includes("[Informasi Tambahan]")) {
      composedEssay = composedEssay + "\n\n[Informasi Tambahan]\n" + extraNotes.join("\n");
    }

    setButtonLoading(submitBtn, true, "Menyimpan ke Database...");
    setButtonLoading(saveDraftBtn, true, "Menyimpan...");

    try {
      const nowIso = new Date().toISOString();
      let appRow = existingApplication;

      // Step A: Insert or Update public.applications
      // Note: RLS & protect_application_status trigger may require initial insert to be 'draft', then updated to 'submitted' after details exist
      if (!appRow) {
        const regNumber = generateRegistrationNumber();
        const insertAppPayload = {
          user_id: user.id,
          program_id: activeProgramId,
          registration_number: regNumber,
          status: "draft"
        };

        const { data: createdApp, error: appInsertErr } = await client
          .from("applications")
          .insert(insertAppPayload)
          .select()
          .single();

        if (appInsertErr) {
          throw new Error("Gagal menyimpan ke tabel applications: " + appInsertErr.message);
        }
        appRow = createdApp;
        existingApplication = createdApp;
      }

      // Step B: Insert or Update public.applicant_details
      const detailsPayload = {
        application_id: appRow.id,
        full_name: fullName || userName || "Peserta",
        national_id: nationalId || null,
        birth_date: birthDate || null,
        gender: gender || null,
        phone: phone || null,
        address: address || null,
        education_level: educationLevel || null,
        institution_name: institutionName || null,
        major: major || null,
        grade_or_gpa: gpaRaw !== "" ? Number(gpaRaw) : null,
        household_income: incomeRaw !== "" ? Number(incomeRaw) : null,
        family_members_count: dependentsRaw !== "" ? parseInt(dependentsRaw, 10) : null,
        motivation_essay: composedEssay || null
      };

      if (existingDetail && existingDetail.id) {
        const { data: updDet, error: detUpdErr } = await client
          .from("applicant_details")
          .update(detailsPayload)
          .eq("id", existingDetail.id)
          .select()
          .maybeSingle();

        if (detUpdErr) {
          throw new Error("Gagal memperbarui applicant_details: " + detUpdErr.message);
        }
        existingDetail = updDet || { ...existingDetail, ...detailsPayload };
      } else {
        const { data: insDet, error: detInsErr } = await client
          .from("applicant_details")
          .insert(detailsPayload)
          .select()
          .maybeSingle();

        if (detInsErr) {
          // Fallback: if row already exists for application_id, update by application_id
          const { data: fallbackDet, error: fbErr } = await client
            .from("applicant_details")
            .update(detailsPayload)
            .eq("application_id", appRow.id)
            .select()
            .maybeSingle();

          if (fbErr) {
            throw new Error("Gagal menyimpan applicant_details: " + detInsErr.message);
          }
          existingDetail = fallbackDet;
        } else {
          existingDetail = insDet;
        }
      }

      // Step C: Process selected document files -> upload to Storage (if available) + save metadata in public.application_documents
      const fileInputs = regForm.querySelectorAll("input[type='file'][data-doc-type]");
      const bucketName = await resolveStorageBucketForUpload(client);
      let uploadedDocsCount = 0;

      for (let i = 0; i < fileInputs.length; i++) {
        const inputEl = fileInputs[i];
        const file = inputEl.files && inputEl.files[0];
        if (!file) continue;

        const docType = inputEl.dataset.docType;
        const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const objectPath = `${user.id}/${appRow.id}/${docType}_${Date.now()}_${safeFileName}`;
        let storedPathValue = `${bucketName}/${objectPath}`;

        try {
          const { error: uploadErr } = await client.storage
            .from(bucketName)
            .upload(objectPath, file, { upsert: true });

          if (uploadErr) {
            console.warn("Storage upload warning (metadata tetap disimpan ke application_documents):", uploadErr.message);
          }
        } catch (storageEx) {
          console.warn("Storage exception:", storageEx);
        }

        const docPayload = {
          application_id: appRow.id,
          document_type: docType,
          file_name: file.name,
          storage_path: storedPathValue,
          verification_status: "pending"
        };

        const { error: docDbErr } = await client
          .from("application_documents")
          .insert(docPayload);

        if (docDbErr) {
          console.warn("Gagal menyimpan metadata dokumen " + docType + ":", docDbErr.message);
        } else {
          uploadedDocsCount += 1;
        }
      }

      // Step D: Update application status to 'submitted' (or keep 'draft')
      if (targetStatus === "submitted" && appRow.status === "draft") {
        const { data: submittedApp, error: subErr } = await client
          .from("applications")
          .update({
            status: "submitted",
            submitted_at: nowIso,
            updated_at: nowIso
          })
          .eq("id", appRow.id)
          .select()
          .maybeSingle();

        if (subErr) {
          console.warn("Update status ke submitted ditolak trigger/policy, tetap tersimpan sebagai draft:", subErr.message);
        } else if (submittedApp) {
          appRow = submittedApp;
          existingApplication = submittedApp;
        }
      }

      if (statusBanner) {
        statusBanner.innerHTML =
          "<strong>Tersimpan di Database Supabase!</strong> Nomor Registrasi: <code>" +
          escapeHtml(appRow.registration_number || appRow.id) +
          "</code> • Status: <strong style='text-transform:uppercase;'>" +
          escapeHtml(appRow.status) +
          "</strong>.";
      }

      const docMsg = uploadedDocsCount > 0 ? ` beserta ${uploadedDocsCount} dokumen persyaratan` : "";
      showFeedback(
        `Berhasil! Data pendaftaran (${appRow.registration_number || appRow.id})${docMsg} telah disimpan ke database Supabase dengan status '${appRow.status.toUpperCase()}' dan langsung tersedia di halaman Admin Scholarship Review.`,
        false
      );

      // WF-02: Registration Notification (only triggered after DB transaction succeeds & status is submitted)
      if (
        String(appRow.status).toLowerCase() === "submitted" &&
        window.EduLabUsabilityEvaluation &&
        typeof window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent === "function"
      ) {
        window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent("WF-02", "registration_submitted", {
          idempotency_key: `WF-02_reg_${appRow.id}_${appRow.status}`,
          application_id: appRow.id,
          registration_number: appRow.registration_number,
          status: appRow.status,
          submitted_at: appRow.submitted_at || nowIso
        });
      }

      // If current user is Admin, offer immediate jump or auto-refresh Scholarship Review
      if (currentUserRole === "admin") {
        setTimeout(function () {
          navigateToDashboardPage("scholarship_review");
        }, 1100);
      }
    } catch (err) {
      console.error("Gagal menyimpan pendaftaran ke Supabase:", err);
      showFeedback(err.message || "Terjadi kesalahan saat menyimpan pendaftaran ke Supabase.", true);
    } finally {
      setButtonLoading(submitBtn, false);
      setButtonLoading(saveDraftBtn, false);
    }
  }

  if (regForm) {
    regForm.onsubmit = function (event) {
      event.preventDefault();
      saveApplicationToSupabase("submitted");
    };
  }

  if (saveDraftBtn) {
    saveDraftBtn.onclick = function () {
      saveApplicationToSupabase("draft");
    };
  }
}

/* ================= FAQ BEASISWA ================= */
function renderScholarshipFAQ() {
  app.innerHTML = `
    <div class="sch-stack">
      <section class="page-title">
        <p>PUSAT INFORMASI &amp; BANTUAN</p>
        <h1>Frequently Asked Questions (FAQ)</h1>
        <span>Pertanyaan umum mengenai persyaratan, proses pendaftaran, dokumen persyaratan, tahapan seleksi, dan pengumuman hasil seleksi Beasiswa EduLab 2026.</span>
      </section>

      <div class="wl-faq-list">
        <details class="wl-glass-card wl-faq-item" open>
          <summary>1. Apa itu Beasiswa EduLab 2026 dan siapa sasaran pesertanya?</summary>
          <p>Beasiswa EduLab 2026 adalah program beasiswa utama pada platform EduLab yang ditujukan bagi mahasiswa perguruan tinggi. Parameter batas semester, IPK minimum, maupun kuota penerima mengacu pada ketetapan resmi panitia yang tercantum di halaman <strong>Tentang Beasiswa</strong>.</p>
        </details>

        <details class="wl-glass-card wl-faq-item">
          <summary>2. Apa saja persyaratan pendaftaran yang harus dipenuhi?</summary>
          <p>Calon peserta wajib terdaftar sebagai mahasiswa perguruan tinggi, memiliki akun pada portal EduLab, mengisi seluruh bagian formulir pendaftaran (biodata, pendidikan, kondisi ekonomi keluarga, prestasi, dan esai motivasi), serta melampirkan dokumen persyaratan yang diwajibkan.</p>
        </details>

        <details class="wl-glass-card wl-faq-item">
          <summary>3. Bagaimana alur proses pendaftaran di platform ini?</summary>
          <p>Setelah login dan masuk ke <strong>Home Dashboard</strong>, buka menu <strong>Tentang Beasiswa</strong> untuk mempelajari ketentuan program, kemudian buka menu <strong>Pendaftaran</strong> untuk mengisi formulir aplikasi beserta kelengkapan dokumen persyaratan.</p>
        </details>

        <details class="wl-glass-card wl-faq-item">
          <summary>4. Dokumen persyaratan apa saja yang wajib diunggah?</summary>
          <p>Terdapat 4 dokumen wajib: (1) Kartu Tanda Penduduk (KTP), (2) Kartu Keluarga (KK), (3) Bukti Penghasilan Orang Tua/Wali, dan (4) Transkrip atau Nilai Akademik. Dokumen ke-5 yaitu Sertifikat Prestasi bersifat opsional apabila Anda memiliki bukti prestasi akademik atau nonakademik.</p>
        </details>

        <details class="wl-glass-card wl-faq-item">
          <summary>5. Bagaimana tahapan seleksi dan komposisi penilaian dilakukan?</summary>
          <p>Aplikasi melewati tahapan status <code>draft</code> &rarr; <code>submitted</code> &rarr; <code>under_review</code> (atau <code>revision_required</code> jika ada dokumen yang harus diperbaiki) &rarr; <code>verified</code>. Berkas yang terverifikasi dinilai berdasarkan 4 kriteria resmi: <strong>Kondisi Ekonomi (40%)</strong>, <strong>Prestasi Akademik (30%)</strong>, <strong>Prestasi Nonakademik (15%)</strong>, dan <strong>Motivasi Belajar (15%)</strong>.</p>
        </details>

        <details class="wl-glass-card wl-faq-item">
          <summary>6. Bagaimana cara melihat pengumuman hasil seleksi?</summary>
          <p>Pengumuman hasil akhir (<code>selected</code> atau <code>rejected</code>) bersifat privat dan hanya dapat diakses oleh masing-masing peserta yang sudah login setelah admin secara resmi mempublikasikan hasil seleksi.</p>
        </details>
      </div>
    </div>
  `;
}

/* ================= HELPERS ================= */
function getTotalConversionRate(metrics = getMetricsByRangeAndChannel(
  currentDateRange,
  currentChannel
)) {

  return formatConversionRate(metrics.conversion_rate);
}

function getSummaryStages(summary = getFilteredSummary()) {

  return [
    { label: "Pengunjung", count: Number(summary.total_pengunjung) },
    { label: "Pendaftar", count: Number(summary.total_daftar) },
    { label: "Seleksi Berkas", count: Number(summary.total_test) },
    { label: "Wawancara", count: Number(summary.total_daftar_ulang) },
    { label: "Diterima", count: Number(summary.total_berkuliah) }
  ];
}

function getHighestDrop(stages) {
  let highestDrop = {
    label: "-",
    value: 0,
    percent: 0
  };

  for (let i = 1; i < stages.length; i++) {
    const previous = stages[i - 1];
    const current = stages[i];

    if (previous.count === 0) continue;

    const dropValue = previous.count - current.count;
    const dropPercent = (dropValue / previous.count) * 100;

    if (dropValue > highestDrop.value) {
      highestDrop = {
        label: `${previous.label} ke ${current.label}`,
        value: dropValue,
        percent: dropPercent
      };
    }
  }

  return highestDrop;
}

/* ================= OVERVIEW ================= */
function renderOverview() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const filteredSources = metrics.sources;

  if (filteredSources.length === 0) {
    renderEmptyState();
    return;
  }

  const summary = metrics.summary;
  const stages = getSummaryStages(summary);
  const highestDrop = getHighestDrop(stages);

  const bestSource = [...filteredSources].sort(function (a, b) {
    return Number(b.conversion_rate) - Number(a.conversion_rate);
  })[0];

  app.innerHTML = `
    <section class="page-title">
      <p>RINGKASAN PENERIMAAN BEASISWA</p>
      <h1>Penerimaan Beasiswa EduLab</h1>
      <span>Pantau dinamika penerimaan ${getDateRangeLabel().toLowerCase()} dan identifikasi hambatan dalam proses seleksi calon siswa.</span>
    </section>

    <section class="summary">
      <div class="summary-card">
        <h3>Total Pengunjung</h3>
        <p data-count-up data-value="${summary.total_pengunjung}">${summary.total_pengunjung.toLocaleString("id-ID")}</p>
      </div>

      <div class="summary-card">
        <h3>Total Pendaftar</h3>
        <p data-count-up data-value="${summary.total_daftar}">${summary.total_daftar.toLocaleString("id-ID")}</p>
      </div>

      <div class="summary-card">
        <h3>Tingkat Penerimaan</h3>
        <p data-count-up data-value="${getTotalConversionRate(metrics)}" data-format="percent" data-decimals="2">${getTotalConversionRate(metrics)}%</p>
      </div>
    </section>

    <section class="dashboard-grid">
      <div class="card">
        <div class="section-header">
          <div>
            <h2>Funnel Penerimaan</h2>
            <span>Alur dari Pengunjung hingga Siswa Diterima</span>
          </div>
        </div>

        <div id="overviewFunnel"></div>
      </div>

      <aside class="card insight-card">
        <h2>Insight Utama</h2>

        <div class="insight-value" data-count-up data-value="${highestDrop.percent.toFixed(1)}" data-format="percent" data-decimals="1">${highestDrop.percent.toFixed(1)}%</div>

        <p>
          Penurunan terbesar terdeteksi antara
          <strong>${highestDrop.label}</strong>.
          Total calon siswa gugur: <span data-count-up data-value="${highestDrop.value}">${highestDrop.value.toLocaleString("id-ID")}</span>.
        </p>

        <hr />

        <p>
          Sumber terbaik:
          <strong>${bestSource.name}</strong>
          dengan tingkat penerimaan ${formatConversionRate(bestSource.conversion_rate)}%.
        </p>

        ${getReportExportMarkup()}
      </aside>
    </section>
  `;

  renderFunnelBars("overviewFunnel", stages);
}

/* ================= CHANNEL ANALYSIS ================= */
function renderChannelAnalysis() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const filteredSources = metrics.sources;

  if (filteredSources.length === 0) {
    renderEmptyState();
    return;
  }

  const channelCards = filteredSources.map(function (source) {
    const badgeClass = source.status === "Alert" ? "risk" : "stable";

    return `
      <div class="channel-card">
        <div class="channel-top">
          <h2>${source.name}</h2>
          <span class="badge ${badgeClass}">${source.status}</span>
        </div>

        <p class="label">Pengunjung</p>
        <h3 data-count-up data-value="${Number(source.pengunjung)}">${Number(source.pengunjung).toLocaleString("id-ID")}</h3>

        <div class="channel-stats">
          <div>
            <span>Diterima</span>
            <strong data-count-up data-value="${Number(source.berkuliah)}">${source.berkuliah}</strong>
          </div>

          <div>
            <span>Tingkat Diterima</span>
            <strong data-count-up data-value="${Number(source.conversion_rate)}" data-format="percent" data-decimals="2">${formatConversionRate(source.conversion_rate)}%</strong>
          </div>
        </div>
      </div>
    `;
  }).join("");

  app.innerHTML = `
    <section class="page-title">
      <p>SUMBER PENDAFTAR</p>
      <h1>Performa Per Channel</h1>
      <span>Pelacakan pendaftaran dan penerimaan ${getDateRangeLabel().toLowerCase()} dari berbagai sumber akuisisi.</span>
    </section>

    <section class="channel-grid">
      ${channelCards}
    </section>

    <section class="card">
      <h2>${getChannelTrafficTitle()}</h2>
      <p class="label">Volume pengunjung ${getDateRangeLabel().toLowerCase()} dari seluruh channel promosi.</p>
      <canvas id="monthlyChart"></canvas>
    </section>
  `;

  renderMonthlyChart();
}

/* ================= FUNNEL DEPTH ================= */
function renderFunnelDepth() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const filteredSources = metrics.sources;

  if (filteredSources.length === 0) {
    renderEmptyState();
    return;
  }

  const stages = getSummaryStages(metrics.summary);
  const highestDrop = getHighestDrop(stages);

  app.innerHTML = `
    <section class="page-title">
      <p>ANALISIS SELEKSI</p>
      <h1>Analisis Funnel Penerimaan</h1>
      <span>Memantau ${getDateRangeLabel().toLowerCase()} progres calon siswa dari kunjungan pertama hingga diterima di bimbel EduLab.</span>
    </section>

    <section class="dashboard-grid">
      <div class="card">
        <h2>Tahapan Seleksi</h2>
        <div id="depthFunnel"></div>
      </div>

      <aside>
        <div class="card friction-card">
          <h2>Hambatan Terbesar</h2>
          <p>
            Penurunan <strong>${highestDrop.percent.toFixed(1)}%</strong>
            antara ${highestDrop.label} menunjukkan hambatan dalam proses seleksi.
          </p>
        </div>

        <div class="card">
          <h3>Tingkat Penerimaan</h3>
          <div class="final-yield" data-count-up data-value="${getTotalConversionRate(metrics)}" data-format="percent" data-decimals="2">${getTotalConversionRate(metrics)}%</div>
          <p>Konversi keseluruhan dari pengunjung hingga siswa yang diterima.</p>
          ${getReportExportMarkup()}
        </div>
      </aside>
    </section>
  `;

  renderFunnelBars("depthFunnel", stages);
}

/* ================= DATA TABLE ================= */
function renderDataTable() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const filteredSources = metrics.sources;

  if (filteredSources.length === 0) {
    renderEmptyState();
    return;
  }

  const summary = metrics.summary;

  const rows = filteredSources.map(function (source) {
    return `
      <tr>   
        <td>${source.name}</td>
        <td data-count-up data-value="${Number(source.pengunjung)}">${Number(source.pengunjung).toLocaleString("id-ID")}</td>
        <td data-count-up data-value="${Number(source.daftar)}">${Number(source.daftar).toLocaleString("id-ID")}</td>
        <td data-count-up data-value="${Number(source.test)}">${Number(source.test).toLocaleString("id-ID")}</td>
        <td data-count-up data-value="${Number(source.daftar_ulang)}">${Number(source.daftar_ulang).toLocaleString("id-ID")}</td>
        <td data-count-up data-value="${Number(source.berkuliah)}">${Number(source.berkuliah).toLocaleString("id-ID")}</td>
        <td data-count-up data-value="${Number(source.conversion_rate)}" data-format="percent" data-decimals="2">${formatConversionRate(source.conversion_rate)}%</td>
        <td>${source.status}</td>
      </tr>
    `;
  }).join("");

  app.innerHTML = `
    <section class="page-title">
      <p>DATA PENERIMAAN</p>
      <h1>Tabel Data Pendaftaran</h1>
      <span>Analisis ${getDateRangeLabel().toLowerCase()} data calon siswa dari seluruh channel promosi digital.</span>
    </section>

    <section class="summary">
      <div class="summary-card">
        <h3>Total Pengunjung</h3>
        <p data-count-up data-value="${summary.total_pengunjung}">${summary.total_pengunjung.toLocaleString("id-ID")}</p>
      </div>

      <div class="summary-card">
        <h3>Rata-rata Penerimaan</h3>
        <p data-count-up data-value="${getTotalConversionRate(metrics)}" data-format="percent" data-decimals="2">${getTotalConversionRate(metrics)}%</p>
      </div>

      <div class="summary-card">
        <h3>Channel Aktif</h3>
        <p data-count-up data-value="${filteredSources.length}">${filteredSources.length}</p>
      </div>
    </section>

    <section class="card">
      <table class="data-table">
        <thead>
          <tr>
            <th>Sumber Channel</th>
            <th>Pengunjung</th>
            <th>Pendaftar</th>
            <th>Seleksi Berkas</th>
            <th>Wawancara</th>
            <th>Diterima</th>
            <th>Tingkat Diterima</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          ${rows}

          <tr class="total-row">
            <td>TOTAL</td>
            <td data-count-up data-value="${summary.total_pengunjung}">${summary.total_pengunjung.toLocaleString("id-ID")}</td>
            <td data-count-up data-value="${summary.total_daftar}">${summary.total_daftar.toLocaleString("id-ID")}</td>
            <td data-count-up data-value="${summary.total_test}">${summary.total_test.toLocaleString("id-ID")}</td>
            <td data-count-up data-value="${summary.total_daftar_ulang}">${summary.total_daftar_ulang.toLocaleString("id-ID")}</td>
            <td data-count-up data-value="${summary.total_berkuliah}">${summary.total_berkuliah.toLocaleString("id-ID")}</td>
            <td data-count-up data-value="${getTotalConversionRate(metrics)}" data-format="percent" data-decimals="2">${getTotalConversionRate(metrics)}%</td>
            <td>Keseluruhan</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;
}

/* ================= FUNNEL BAR ================= */
function renderFunnelBars(containerId, stages) {
  const container = document.getElementById(containerId);
  const firstCount = stages[0].count;

  container.innerHTML = stages.map(function (stage, index) {
    const width = firstCount === 0 ? 0 : (stage.count / firstCount) * 100;

    let dropText = "";

    if (index > 0) {
      const previous = stages[index - 1];

      if (previous.count > 0) {
        const drop = previous.count - stage.count;
        const dropPercent = (drop / previous.count) * 100;

        dropText = `
          <div class="drop">
            ${dropPercent.toFixed(1)}% drop-off
          </div>
        `;
      }
    }

    return `
      <div class="funnel-stage">
        <div class="stage-label">
          <strong>${stage.label}</strong>
          <span data-count-up data-value="${stage.count}">${stage.count.toLocaleString("id-ID")}</span>
        </div>

        <div class="bar-bg">
          <div class="bar-fill" data-width="${width}" style="width: 0%"></div>
        </div>

        ${dropText}
      </div>
    `;
  }).join("");
}

/* ================= CHART ================= */
function getSmoothChartOptions() {
  return {
    responsive: true,
    animation: {
      duration: 1200,
      easing: "easeOutQuart"
    },
    transitions: {
      active: {
        animation: {
          duration: 400
        }
      },
      resize: {
        animation: {
          duration: 600
        }
      },
      show: {
        animations: {
          x: {
            from: 0,
            duration: 900,
            easing: "easeOutQuart"
          },
          y: {
            from: 0,
            duration: 900,
            easing: "easeOutQuart"
          }
        }
      },
      hide: {
        animation: {
          duration: 300
        }
      }
    },
    hover: {
      mode: "nearest",
      intersect: true,
      animationDuration: 250
    },
    plugins: {
      legend: {
        labels: {
          color: "#cbd5e1"
        }
      }
    },
    scales: {
      x: {
        ticks: { color: "#cbd5e1" },
        grid: { color: "rgba(255,255,255,0.06)" }
      },
      y: {
        beginAtZero: true,
        ticks: { color: "#cbd5e1" },
        grid: { color: "rgba(255,255,255,0.06)" }
      }
    }
  };
}

function renderMonthlyChart() {
  if (typeof Chart === "undefined") {
    const chart = document.getElementById("monthlyChart");

    if (chart) {
      const chartMessage = document.createElement("div");
      chartMessage.className = "empty-state";
      chartMessage.innerHTML = `
        <h2>Grafik belum tersedia</h2>
        <p>Chart.js gagal dimuat. Data channel tetap bisa dibaca.</p>
      `;

      chart.replaceWith(chartMessage);
    }

    return;
  }

  const monthlyData = getChartDataByDateRange();

  const labels = monthlyData.map(item => item.month);
  const googleAds = monthlyData.map(item => item.google_ads);
  const instagram = monthlyData.map(item => item.instagram);
  const twitterX = monthlyData.map(item => item.twitter_x);
  const website = monthlyData.map(item => item.website);

  const ctx = document.getElementById("monthlyChart").getContext("2d");

  if (monthlyChart) {
    monthlyChart.destroy();
    monthlyChart = null;
  }

  monthlyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Google Ads",
          data: googleAds,
          backgroundColor: "rgba(79, 140, 255, 0.7)",
          hoverBackgroundColor: "rgba(79, 140, 255, 0.95)",
          hoverBorderColor: "rgba(191, 219, 254, 0.95)",
          hoverBorderWidth: 2
        },
        {
          label: "Instagram",
          data: instagram,
          backgroundColor: "rgba(0, 212, 255, 0.7)",
          hoverBackgroundColor: "rgba(0, 212, 255, 0.95)",
          hoverBorderColor: "rgba(207, 250, 254, 0.95)",
          hoverBorderWidth: 2
        },
        {
          label: "Twitter/X",
          data: twitterX,
          backgroundColor: "rgba(255, 99, 132, 0.7)",
          hoverBackgroundColor: "rgba(255, 99, 132, 0.95)",
          hoverBorderColor: "rgba(255, 228, 230, 0.95)",
          hoverBorderWidth: 2
        },
        {
          label: "Website",
          data: website,
          backgroundColor: "rgba(34, 197, 94, 0.7)",
          hoverBackgroundColor: "rgba(34, 197, 94, 0.95)",
          hoverBorderColor: "rgba(220, 252, 231, 0.95)",
          hoverBorderWidth: 2
        }
      ]
    },
    options: getSmoothChartOptions()
  });
}

/* ================= DOWNLOAD REPORT ================= */
function getReportFileName(extension) {
  const period = getDateRangeLabel().toLowerCase().replace(/\s+/g, "-");
  const channel = (currentChannel === "all" ? "all-channels" : currentChannel)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  return `edulab-penerimaan-bimbel-${period}-${channel}.${extension}`;
}

function getCurrentReportData() {
  if (!appData) {
    return null;
  }

  const summary = getFilteredSummary();
  const funnelData = getSummaryStages();
  const sources = getFilteredSources();
  const highestDrop = getHighestDrop(funnelData);
  const bestSource = sources.length > 0
    ? [...sources].sort(function (a, b) {
      return Number(b.conversion_rate) - Number(a.conversion_rate);
    })[0]
    : null;

  return {
    title: "EduLab Beasiswa — Laporan Penerimaan",
    metadata: appData.metadata || {},
    selectedPeriod: getDateRangeLabel(),
    selectedChannel: currentChannel === "all" ? "All Channels" : currentChannel,
    selectedPeriodValue: currentDateRange,
    summary: summary,
    funnelData: funnelData,
    sources: sources,
    chartData: getChartDataByDateRange(),
    highestDrop: highestDrop,
    bestSource: bestSource,
    generatedAt: new Date().toLocaleString("id-ID")
  };
}

function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type: type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}

function downloadJSONReport() {
  const reportData = getCurrentReportData();

  if (!reportData) {
    alert("Data belum siap.");
    return;
  }

  const jsonData = JSON.stringify(reportData, null, 2);
  downloadBlob(jsonData, getReportFileName("json"), "application/json");
}

function escapeCSVValue(value) {
  const text = String(value ?? "");

  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function addCSVRow(rows, values) {
  rows.push(values.map(escapeCSVValue).join(","));
}

function downloadCSVReport() {
  const reportData = getCurrentReportData();

  if (!reportData) {
    alert("Data belum siap.");
    return;
  }

  const rows = [];

  addCSVRow(rows, ["EduLab Beasiswa Belajar — Laporan Penerimaan"]);
  addCSVRow(rows, ["Generated At", reportData.generatedAt]);
  addCSVRow(rows, ["Period", reportData.selectedPeriod]);
  addCSVRow(rows, ["Channel", reportData.selectedChannel]);
  rows.push("");

  addCSVRow(rows, ["Summary"]);
  addCSVRow(rows, ["Metric", "Value"]);
  addCSVRow(rows, ["Total Pengunjung", reportData.summary.total_pengunjung]);
  addCSVRow(rows, ["Total Pendaftar", reportData.summary.total_daftar]);
  addCSVRow(rows, ["Tingkat Penerimaan", `${getTotalConversionRate()}%`]);
  rows.push("");

  addCSVRow(rows, ["Funnel Data"]);
  addCSVRow(rows, ["Stage", "Value"]);
  reportData.funnelData.forEach(function (stage) {
    addCSVRow(rows, [stage.label, stage.count]);
  });
  rows.push("");

  addCSVRow(rows, ["Channel Data"]);
  addCSVRow(rows, [
    "Sumber Channel",
    "Pengunjung",
    "Pendaftar",
    "Seleksi Berkas",
    "Wawancara",
    "Diterima",
    "Tingkat Diterima",
    "Status"
  ]);

  reportData.sources.forEach(function (source) {
    addCSVRow(rows, [
      source.name,
      source.pengunjung,
      source.daftar,
      source.test,
      source.daftar_ulang,
      source.berkuliah,
      `${formatConversionRate(source.conversion_rate)}%`,
      source.status
    ]);
  });

  downloadBlob(rows.join("\n"), getReportFileName("csv"), "text/csv;charset=utf-8");
}

function addPDFLine(doc, label, value, x, y) {
  doc.text(`${label}: ${value}`, x, y);
}

function downloadPDFReport() {
  const reportData = getCurrentReportData();

  if (!reportData) {
    alert("Data belum siap.");
    return;
  }

  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert("Library PDF belum siap. Coba refresh halaman.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const left = 14;
  let y = 18;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("EduLab Beasiswa — Laporan Penerimaan", left, y);

  y += 10;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  addPDFLine(doc, "Generated At", reportData.generatedAt, left, y);
  y += 6;
  addPDFLine(doc, "Period", reportData.selectedPeriod, left, y);
  y += 6;
  addPDFLine(doc, "Channel", reportData.selectedChannel, left, y);

  y += 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Summary Metrics", left, y);

  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  addPDFLine(doc, "Total Pengunjung", reportData.summary.total_pengunjung.toLocaleString("id-ID"), left, y);
  y += 6;
  addPDFLine(doc, "Total Pendaftar", reportData.summary.total_daftar.toLocaleString("id-ID"), left, y);
  y += 6;
  addPDFLine(doc, "Tingkat Penerimaan", `${getTotalConversionRate()}%`, left, y);

  y += 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Funnel Stages", left, y);

  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  reportData.funnelData.forEach(function (stage) {
    addPDFLine(doc, stage.label, stage.count.toLocaleString("id-ID"), left, y);
    y += 6;
  });

  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Insights", left, y);

  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  addPDFLine(doc, "Highest Drop-off", `${reportData.highestDrop.percent.toFixed(1)}% (${reportData.highestDrop.label})`, left, y);
  y += 6;
  addPDFLine(doc, "Users Lost", reportData.highestDrop.value.toLocaleString("id-ID"), left, y);
  y += 6;
  addPDFLine(
    doc,
    "Best Channel",
    reportData.bestSource
      ? `${reportData.bestSource.name} (${formatConversionRate(reportData.bestSource.conversion_rate)}%)`
      : "-",
    left,
    y
  );

  if (monthlyChart) {
    try {
      const chartImage = monthlyChart.toBase64Image();
      y += 12;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text("Chart Snapshot", left, y);
      y += 5;
      doc.addImage(chartImage, "PNG", left, y, 180, 80);
    } catch (error) {
      console.warn("Chart image tidak bisa ditambahkan ke PDF:", error);
    }
  }

  doc.save(getReportFileName("pdf"));
}

function setupReportExport() {
  document.querySelectorAll("[data-report-toggle]").forEach(function (toggle) {
    toggle.onclick = function () {
      const exportMenu = toggle.closest(".report-export").querySelector(".export-menu");
      exportMenu.hidden = !exportMenu.hidden;
    };
  });

  document.querySelectorAll("[data-export-type]").forEach(function (button) {
    button.onclick = function () {
      const exportMenu = button.closest(".export-menu");
      const exportType = button.dataset.exportType;

      exportMenu.hidden = true;

      if (exportType === "pdf") downloadPDFReport();
      if (exportType === "csv") downloadCSVReport();
      if (exportType === "json") downloadJSONReport();
    };
  });
}

function downloadReport() {
  downloadJSONReport();
}

/* ================= INIT ================= */
const THEME_STORAGE_KEY = "edulab_theme";

function getInitialTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      return saved;
    }
  } catch (err) {
    // Abaikan jika localStorage diblokir
  }

  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }

  return "light";
}

function updateThemeSwitcherButtons(activeTheme) {
  document.querySelectorAll("[data-theme-choice]").forEach(function (button) {
    const isActive = button.dataset.themeChoice === activeTheme;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function applyTheme(theme, persist = true) {
  const validTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", validTheme);
  updateThemeSwitcherButtons(validTheme);

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, validTheme);
    } catch (err) {
      // Abaikan jika localStorage diblokir
    }
  }
}

function initSidebarAndThemeEnhancements() {
  applyTheme(getInitialTheme(), false);

  const sidebar = document.getElementById("dashboardSidebar");
  const toggle = document.getElementById("mobileNavToggle");
  const sidebarBottom = sidebar ? sidebar.querySelector(".sidebar-bottom") : null;

  // 1. Inject Theme Switcher di bagian bawah hamburger navigation
  if (sidebarBottom && !document.getElementById("edulabThemeSwitcher")) {
    const switcherWrapper = document.createElement("div");
    switcherWrapper.id = "edulabThemeSwitcher";
    switcherWrapper.className = "theme-switcher";
    switcherWrapper.innerHTML = `
      <span class="theme-switcher-label">TEMA TAMPILAN</span>
      <div class="theme-switcher-group" role="group" aria-label="Pilih tema tampilan">
        <button type="button" class="theme-option-btn" data-theme-choice="light" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          </svg>
          <span>Light</span>
        </button>
        <button type="button" class="theme-option-btn" data-theme-choice="dark" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
          <span>Dark</span>
        </button>
      </div>
    `;

    sidebarBottom.insertBefore(switcherWrapper, sidebarBottom.firstChild);
    updateThemeSwitcherButtons(document.documentElement.getAttribute("data-theme") || "light");

    switcherWrapper.querySelectorAll("[data-theme-choice]").forEach(function (button) {
      button.addEventListener("click", function () {
        applyTheme(button.dataset.themeChoice, true);
      });
    });
  }

  // 2. Inject Navigation Backdrop Blur Overlay
  let backdrop = document.getElementById("sidebarBackdrop");
  if (dashboardPage && sidebar && !backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "sidebarBackdrop";
    backdrop.className = "sidebar-backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    dashboardPage.insertBefore(backdrop, sidebar);
  }

  function closeNavigationDrawer() {
    if (!sidebar) return;
    sidebar.classList.remove("is-open");
    document.body.classList.remove("nav-open");
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
    }
  }

  // Klik di luar sidebar (backdrop) menutup navigation
  if (backdrop) {
    backdrop.addEventListener("click", function () {
      closeNavigationDrawer();
    });
  }

  // Klik luar sidebar pada area dokumen
  document.addEventListener("mousedown", function (event) {
    if (!sidebar || !sidebar.classList.contains("is-open")) return;
    const clickedInsideSidebar = sidebar.contains(event.target);
    const clickedToggle = toggle && toggle.contains(event.target);
    if (!clickedInsideSidebar && !clickedToggle) {
      closeNavigationDrawer();
    }
  });

  // Tombol Escape menutup navigation
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && sidebar && sidebar.classList.contains("is-open")) {
      closeNavigationDrawer();
      if (toggle) toggle.focus();
    }
  });

  // Override global showPage() dari inline script agar tetap memakai transisi halaman yang sama
  if (typeof window.showPage === "function") {
    const originalShowPage = window.showPage;
    window.showPage = function (pageId) {
      originalShowPage(pageId);
      const targetEl = document.getElementById(pageId);
      triggerElementEntrance(targetEl, "page-transition-enter");
    };
  }
}

applyTheme(getInitialTheme(), false);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSidebarAndThemeEnhancements);
} else {
  initSidebarAndThemeEnhancements();
}

window.addEventListener("load", async function () {
  try {
    const user = await getCurrentSupabaseUser();

    if (user) {
      showDashboardPage();
      return;
    }
  } catch (error) {
    console.error("Gagal mengecek session Supabase:", error);
  }

  showLandingPage();
});
