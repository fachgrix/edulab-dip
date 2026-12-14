/*
 * EduLab Real Visitor Tracking
 * ------------------------------------------------------------
 * - Mencatat event "page_view" ke tabel Supabase public.analytics_events.
 * - Visitor ID anonim (UUID) disimpan di localStorage -> sama di browser yang sama.
 * - Sumber trafik: UTM parameters -> document.referrer -> Direct.
 * - TIDAK menyimpan IP, NIK, password, token, email, query string, atau hash URL.
 * - Hanya memakai publishable/anon key (aman untuk frontend). JANGAN taruh service_role key di sini.
 * - Aman dimuat berkali-kali: hanya inisialisasi sekali per halaman.
 */
(function () {
  "use strict";

  // Guard: cegah inisialisasi ganda jika script terpasang lebih dari sekali.
  if (window.__eduLabAnalyticsLoaded) return;
  window.__eduLabAnalyticsLoaded = true;

  var CONFIG = {
    supabaseUrl: "https://frybivulkprzhtgccehj.supabase.co",
    publishableKey: "sb_publishable_gScSFQOzA5SSxTL5vsX6Ew_dxAeliKg",
    table: "analytics_events",
    visitorKey: "edulab_visitor_id",
    sessionKey: "edulab_session_id",
    attributionKey: "edulab_session_attribution",
    settleMs: 400
  };

  // Section SPA yang dilacak -> nama halaman virtual.
  var PAGE_SECTIONS = {
    landingPage: "landing",
    registerPage: "register",
    loginPage: "login",
    dashboardPage: "admin_dashboard",
    applicantDashboardPage: "applicant_dashboard"
  };

  /* ---------------- Utilities ---------------- */

  function uuidv4() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map.call(bytes, function (b) {
      return ("0" + b.toString(16)).slice(-2);
    }).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" +
      hex.slice(16, 20) + "-" + hex.slice(20);
  }

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function getStoredId(storage, key) {
    try {
      var existing = storage.getItem(key);
      if (existing && UUID_RE.test(existing)) return existing;
      var created = uuidv4();
      storage.setItem(key, created);
      return created;
    } catch (e) {
      return null; // storage diblokir -> fallback di pemanggil
    }
  }

  var memoryVisitorId = null;
  function getVisitorId() {
    var id = getStoredId(window.localStorage, CONFIG.visitorKey);
    if (id) return id;
    if (!memoryVisitorId) memoryVisitorId = uuidv4();
    return memoryVisitorId;
  }

  function getSessionId() {
    return getStoredId(window.sessionStorage, CONFIG.sessionKey);
  }

  function clean(value, maxLen) {
    if (value === null || value === undefined) return null;
    var text = String(value).trim().toLowerCase().replace(/[^a-z0-9._\-\s/]/g, "").slice(0, maxLen || 100);
    return text || null;
  }

  function getHostname(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    } catch (e) {
      return null;
    }
  }

  function getDeviceType() {
    var ua = navigator.userAgent || "";
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
    if (/Mobi|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return "mobile";
    return "desktop";
  }

  /* ---------------- Traffic source ---------------- */

  // [pola, nama sumber, medium default untuk referrer]
  var SOURCE_RULES = [
    [/(^|\.)instagram\.com$|^ig$|instagram/, "Instagram", "social"],
    [/(^|\.)google\.[a-z.]+$|^google/, "Google", "organic"],
    [/(^|\.)facebook\.com$|(^|\.)fb\.(com|me)$|^fb$|facebook/, "Facebook", "social"],
    [/(^|\.)tiktok\.com$|tiktok/, "TikTok", "social"],
    [/(^|\.)(twitter\.com|x\.com|t\.co)$|^twitter|^x$/, "Twitter/X", "social"],
    [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|youtube/, "YouTube", "social"],
    [/(^|\.)whatsapp\.com$|(^|\.)wa\.me$|^wa$|whatsapp/, "WhatsApp", "social"],
    [/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$|linkedin/, "LinkedIn", "social"],
    [/(^|\.)(chatgpt\.com|openai\.com|chat\.openai\.com)$|^chatgpt|^openai/, "ChatGPT", "referral"],
    [/(^|\.)(bing\.com|yahoo\.com|duckduckgo\.com|yandex\.[a-z]+)$/, "Search Lainnya", "organic"]
  ];

  function matchSource(value) {
    if (!value) return null;
    for (var i = 0; i < SOURCE_RULES.length; i++) {
      if (SOURCE_RULES[i][0].test(value)) return SOURCE_RULES[i];
    }
    return null;
  }

  function detectAttribution() {
    var params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (e) {
      params = { get: function () { return null; } };
    }

    var utmSource = clean(params.get("utm_source"));
    var utmMedium = clean(params.get("utm_medium"));
    var utmCampaign = clean(params.get("utm_campaign"));
    var referrerDomain = document.referrer ? getHostname(document.referrer) : null;
    var ownHost = window.location.hostname.toLowerCase().replace(/^www\./, "");
    if (referrerDomain === ownHost) referrerDomain = null; // navigasi internal = bukan referral

    // 1) UTM parameters
    if (utmSource) {
      var utmRule = matchSource(utmSource);
      return {
        source: utmRule ? utmRule[1] : "Other",
        medium: utmMedium,
        campaign: utmCampaign,
        utm_source: utmSource,
        referrer_domain: referrerDomain
      };
    }

    // 2) document.referrer
    if (referrerDomain) {
      var refRule = matchSource(referrerDomain);
      return {
        source: refRule ? refRule[1] : "Referral",
        medium: utmMedium || (refRule ? refRule[2] : "referral"),
        campaign: utmCampaign,
        utm_source: null,
        referrer_domain: referrerDomain
      };
    }

    // 3) Direct
    return {
      source: "Direct",
      medium: utmMedium || "none",
      campaign: utmCampaign,
      utm_source: null,
      referrer_domain: null
    };
  }

  // Atribusi dihitung sekali per sesi (first-touch), supaya page view berikutnya
  // di sesi yang sama tetap membawa sumber asli kunjungan.
  function getAttribution() {
    var hasUtm = /[?&]utm_source=/.test(window.location.search);
    try {
      var stored = window.sessionStorage.getItem(CONFIG.attributionKey);
      if (stored && !hasUtm) return JSON.parse(stored);
      var fresh = detectAttribution();
      window.sessionStorage.setItem(CONFIG.attributionKey, JSON.stringify(fresh));
      return fresh;
    } catch (e) {
      return detectAttribution();
    }
  }

  /* ---------------- Sender ---------------- */

  function sendEvent(payload) {
    var url = CONFIG.supabaseUrl + "/rest/v1/" + CONFIG.table;
    try {
      return fetch(url, {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: CONFIG.publishableKey,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify(payload)
      }).then(function (response) {
        if (!response.ok) {
          console.warn("[EduLab Analytics] Gagal mencatat event:", response.status);
        }
        return response.ok;
      }).catch(function (error) {
        console.warn("[EduLab Analytics] Event tidak terkirim:", error && error.message);
        return false;
      });
    } catch (error) {
      return Promise.resolve(false);
    }
  }

  /* ---------------- Page view tracking ---------------- */

  var lastTrackedPage = null;
  var settleTimer = null;

  function getVisiblePageName() {
    for (var id in PAGE_SECTIONS) {
      var el = document.getElementById(id);
      if (el && !el.classList.contains("hidden")) return PAGE_SECTIONS[id];
    }
    return null;
  }

  function trackPageView(pageName) {
    var name = pageName || getVisiblePageName() || "unknown";
    if (name === lastTrackedPage) return Promise.resolve(false); // cegah duplikasi beruntun
    lastTrackedPage = name;

    var attribution = getAttribution();
    var payload = {
      id: uuidv4(),
      event_name: "page_view",
      visitor_id: getVisitorId(),
      session_id: getSessionId(),
      page_path: (window.location.pathname || "/").slice(0, 300), // tanpa query & hash
      page_name: name,
      source: attribution.source,
      medium: attribution.medium,
      campaign: attribution.campaign,
      utm_source: attribution.utm_source,
      referrer_domain: attribution.referrer_domain,
      device_type: getDeviceType()
    };

    return sendEvent(payload);
  }

  // Tunggu perpindahan section stabil (mis. landing -> login -> dashboard sekaligus)
  // agar hanya halaman akhir yang tercatat.
  function scheduleTrack() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () {
      trackPageView();
    }, CONFIG.settleMs);
  }

  function observeSections() {
    if (!("MutationObserver" in window)) return;
    var observer = new MutationObserver(scheduleTrack);
    Object.keys(PAGE_SECTIONS).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) observer.observe(el, { attributes: true, attributeFilter: ["class"] });
    });
  }

  function init() {
    observeSections();
    scheduleTrack(); // page view awal untuk setiap load / refresh
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  // API kecil untuk debugging / pengujian (tidak mengekspos data sensitif).
  window.EduLabAnalytics = {
    getVisitorId: getVisitorId
  };
})();