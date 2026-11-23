/*
 * EduLab AI Chatbot
 * Configure WEBHOOK_URL with the n8n Production URL after deployment.
 * Never place Gemini, Telegram, or Supabase service-role secrets in this file.
 */
(function () {
  "use strict";

  const WEBHOOK_URL = "https://letter-quintuple-laxative.ngrok-free.dev/webhook/edulab-chat";
  const SESSION_STORAGE_KEY = "edulab_ai_session_id";

  let sessionId = null;
  let initialized = false;
  let isSending = false;

  const $ = (id) => document.getElementById(id);

  function getSupabase() {
    return window.eduLabSupabase || null;
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  async function ensureSession() {
    const client = getSupabase();
    if (!client) throw new Error("Koneksi akun EduLab belum siap. Coba muat ulang halaman.");

    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");

    const user = userData.user;
    const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);

    if (stored) {
      const { data, error } = await client
        .from("chat_sessions")
        .select("id")
        .eq("id", stored)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!error && data) {
        sessionId = stored;
        return sessionId;
      }
    }

    sessionId = createId();
    const { error: insertError } = await client
      .from("chat_sessions")
      .insert({ id: sessionId, user_id: user.id, title: "Percakapan EduLab AI" });

    if (insertError) throw new Error("Gagal membuat sesi chat: " + insertError.message);

    sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    return sessionId;
  }

  function appendMessage(role, text) {
    const container = $("edulabChatMessages");
    const welcome = container.querySelector(".edulab-chat-welcome");
    if (welcome) welcome.remove();

    const wrapper = document.createElement("div");
    wrapper.className = "edulab-chat-message " + role;

    const bubble = document.createElement("div");
    bubble.className = "edulab-chat-bubble";
    bubble.textContent = text;

    const meta = document.createElement("span");
    meta.className = "edulab-chat-meta";
    meta.textContent = role === "user" ? "Kamu" : "EduLab AI";

    wrapper.appendChild(bubble);
    wrapper.appendChild(meta);
    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
    return wrapper;
  }

  function setStatus(message, isError) {
    const status = $("edulabChatStatus");
    status.textContent = message || "";
    status.classList.toggle("error", Boolean(isError));
  }

  function setSending(value) {
    isSending = value;
    $("edulabChatSend").disabled = value;
    $("edulabChatInput").disabled = value;
    if (value) {
      setStatus("EduLab AI sedang menyusun jawaban…", false);
    } else {
      setStatus("", false);
    }
  }

  async function sendMessage(message) {
    const clean = String(message || "").trim();
    if (!clean || isSending) return;

    if (!WEBHOOK_URL || WEBHOOK_URL.includes("PASTE_N8N_")) {
      setStatus("URL webhook n8n belum dikonfigurasi di js/chatbot.js.", true);
      return;
    }

    appendMessage("user", clean);
    $("edulabChatInput").value = "";
    setSending(true);

    try {
      const activeSessionId = await ensureSession();
      const client = getSupabase();
      const { data: userData } = await client.auth.getUser();

      const response = await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          question: clean,
          session_id: activeSessionId,
          user_id: userData.user.id,
          mode: "both"
        })
      });

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error("Respons server tidak berbentuk JSON.");
      }

      if (!response.ok || payload.success === false) {
        throw new Error(payload.reply || payload.error || ("Webhook gagal (HTTP " + response.status + ")."));
      }

      if (!payload.reply) throw new Error("Gemini tidak mengirimkan teks jawaban.");
      appendMessage("assistant", payload.reply);
    } catch (error) {
      console.error("EduLab chatbot error:", error);
      setStatus(error.message || "Tidak dapat menghubungi EduLab AI.", true);
    } finally {
      setSending(false);
      $("edulabChatInput").focus();
    }
  }

  function init() {
    if (initialized || !$("edulabChatbot")) return;
    initialized = true;

    const panel = $("edulabChatPanel");
    const toggle = $("edulabChatToggle");

    toggle.addEventListener("click", () => {
      const opening = panel.hidden;
      panel.hidden = !opening;
      toggle.setAttribute("aria-expanded", String(opening));
      if (opening) $("edulabChatInput").focus();
    });

    $("edulabChatClose").addEventListener("click", () => {
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    });

    $("edulabChatNew").addEventListener("click", async () => {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      sessionId = null;
      $("edulabChatMessages").innerHTML = `
        <div class="edulab-chat-welcome">
          <div class="edulab-chat-welcome-icon">✦</div>
          <strong>Percakapan baru dimulai.</strong>
          <p>Silakan tanyakan apa yang ingin kamu pelajari hari ini.</p>
          <div class="edulab-chat-suggestions">
            <button type="button" data-chat-suggestion="Apa saja fitur yang tersedia di EduLab?">Fitur EduLab</button>
            <button type="button" data-chat-suggestion="Bantu jelaskan konsep fotosintesis dengan sederhana.">Belajar materi</button>
          </div>
        </div>`;
      setStatus("Sesi baru siap.", false);
    });

    $("edulabChatForm").addEventListener("submit", (event) => {
      event.preventDefault();
      sendMessage($("edulabChatInput").value);
    });

    $("edulabChatMessages").addEventListener("click", (event) => {
      const button = event.target.closest("[data-chat-suggestion]");
      if (button) sendMessage(button.dataset.chatSuggestion);
    });

    $("edulabChatInput").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        $("edulabChatForm").requestSubmit();
      }
    });
  }

  window.EduLabChatbot = {
    onDashboardReady: init
  };
})();
