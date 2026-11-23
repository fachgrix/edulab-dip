-- ============================================================================
-- EDULAB 2026 — ADDITIVE SQL MIGRATION: USABILITY EVALUATION & AUTOMATION LOGS
-- File: supabase/migrations/20261123_ucd_usability_and_automation.sql
--
-- PENTING (DATABASE RULES):
-- 1. Script ini bersifat ADDITIVE (IF NOT EXISTS) dan TIDAK menghapus atau
--    mengubah tabel existing (applications, applicant_details, selection_results,
--    chat_sessions, dll.).
-- 2. Periksa terlebih dahulu sebelum dijalankan di Supabase SQL Editor.
-- 3. Mengaktifkan Row Level Security (RLS) ketat sehingga Participant dan Admin
--    terisolasi dengan aman.
-- ============================================================================

-- Helper function untuk memeriksa apakah user saat ini adalah admin
CREATE OR REPLACE FUNCTION public.is_edulab_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND lower(ur.role) = 'admin'
  );
$$;

-- ============================================================================
-- 1. TABEL: public.usability_sus_responses
-- Menyimpan 10 jawaban kuesioner System Usability Scale (SUS) standar
-- dengan pemisahan peran evaluator ('participant' vs 'admin').
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.usability_sus_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  evaluator_role text NOT NULL CHECK (evaluator_role IN ('participant', 'admin')),
  q1 smallint NOT NULL CHECK (q1 BETWEEN 1 AND 5),
  q2 smallint NOT NULL CHECK (q2 BETWEEN 1 AND 5),
  q3 smallint NOT NULL CHECK (q3 BETWEEN 1 AND 5),
  q4 smallint NOT NULL CHECK (q4 BETWEEN 1 AND 5),
  q5 smallint NOT NULL CHECK (q5 BETWEEN 1 AND 5),
  q6 smallint NOT NULL CHECK (q6 BETWEEN 1 AND 5),
  q7 smallint NOT NULL CHECK (q7 BETWEEN 1 AND 5),
  q8 smallint NOT NULL CHECK (q8 BETWEEN 1 AND 5),
  q9 smallint NOT NULL CHECK (q9 BETWEEN 1 AND 5),
  q10 smallint NOT NULL CHECK (q10 BETWEEN 1 AND 5),
  odd_contribution smallint NOT NULL CHECK (odd_contribution BETWEEN 0 AND 20),
  even_contribution smallint NOT NULL CHECK (even_contribution BETWEEN 0 AND 20),
  total_contribution smallint NOT NULL CHECK (total_contribution BETWEEN 0 AND 40),
  sus_score numeric(5,2) NOT NULL CHECK (sus_score >= 0 AND sus_score <= 100),
  comment text,
  app_context text DEFAULT 'edulab_scholarship_2026',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sus_responses_user_id ON public.usability_sus_responses(user_id);
CREATE INDEX IF NOT EXISTS idx_sus_responses_role ON public.usability_sus_responses(evaluator_role);
CREATE INDEX IF NOT EXISTS idx_sus_responses_created_at ON public.usability_sus_responses(created_at DESC);

ALTER TABLE public.usability_sus_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own SUS response" ON public.usability_sus_responses;
CREATE POLICY "Users can insert own SUS response"
ON public.usability_sus_responses
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own SUS responses or admin views all" ON public.usability_sus_responses;
CREATE POLICY "Users can view own SUS responses or admin views all"
ON public.usability_sus_responses
FOR SELECT
TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin());

-- ============================================================================
-- 2. TABEL: public.usability_feedback
-- Menyimpan laporan kesulitan, bug UI, bagian membingungkan, dan saran pengguna
-- tanpa meminta informasi pribadi sensitif (NIK/alamat/penghasilan).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.usability_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  evaluator_role text NOT NULL CHECK (evaluator_role IN ('participant', 'admin')),
  category text NOT NULL CHECK (category IN (
    'difficulty',
    'ui_bug',
    'confusing_section',
    'suggestion'
  )),
  page_context text NOT NULL DEFAULT 'home',
  severity text NOT NULL DEFAULT 'low' CHECK (severity IN ('low', 'medium', 'high')),
  description text NOT NULL CHECK (char_length(trim(description)) >= 10),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usability_feedback_user_id ON public.usability_feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_usability_feedback_role ON public.usability_feedback(evaluator_role);
CREATE INDEX IF NOT EXISTS idx_usability_feedback_category ON public.usability_feedback(category);

ALTER TABLE public.usability_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own usability feedback" ON public.usability_feedback;
CREATE POLICY "Users can insert own usability feedback"
ON public.usability_feedback
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own feedback or admin views all" ON public.usability_feedback;
CREATE POLICY "Users can view own feedback or admin views all"
ON public.usability_feedback
FOR SELECT
TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Admins can update feedback status" ON public.usability_feedback;
CREATE POLICY "Admins can update feedback status"
ON public.usability_feedback
FOR UPDATE
TO authenticated
USING (public.is_edulab_admin())
WITH CHECK (public.is_edulab_admin());

-- ============================================================================
-- 3. TABEL: public.usability_test_sessions
-- Mencatat hasil pelaksanaan skenario Usability Testing (6 tugas Participant,
-- 6 tugas Admin): Task Completion, Waktu Penyelesaian (detik), Kesalahan Fatal,
-- Hambatan yang ditemukan, dan Feedback tugas.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.usability_test_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  evaluator_role text NOT NULL CHECK (evaluator_role IN ('participant', 'admin')),
  task_code text NOT NULL,
  task_title text NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  duration_seconds integer NOT NULL CHECK (duration_seconds >= 0),
  error_count integer NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  fatal_error_count integer NOT NULL DEFAULT 0 CHECK (fatal_error_count >= 0),
  obstacles_noted text,
  user_feedback text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usability_test_user_id ON public.usability_test_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_usability_test_role ON public.usability_test_sessions(evaluator_role);
CREATE INDEX IF NOT EXISTS idx_usability_test_task_code ON public.usability_test_sessions(task_code);

ALTER TABLE public.usability_test_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own usability test records" ON public.usability_test_sessions;
CREATE POLICY "Users can insert own usability test records"
ON public.usability_test_sessions
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own usability test records or admin views all" ON public.usability_test_sessions;
CREATE POLICY "Users can view own usability test records or admin views all"
ON public.usability_test_sessions
FOR SELECT
TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin());

-- ============================================================================
-- 4. TABEL: public.automation_delivery_logs
-- Mencatat pengiriman event ke workflow n8n (WF-02 s.d. WF-06), mendukung
-- deduplikasi event (idempotency_key), batas frekuensi reminder, dan error log.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.automation_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_code text NOT NULL CHECK (workflow_code IN ('WF-02', 'WF-03', 'WF-04', 'WF-05', 'WF-06')),
  event_type text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  application_id uuid,
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN (
    'pending',
    'sent',
    'failed',
    'skipped_duplicate',
    'queued_local'
  )),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  response_status integer,
  error_message text,
  payload_summary jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_logs_workflow ON public.automation_delivery_logs(workflow_code);
CREATE INDEX IF NOT EXISTS idx_automation_logs_user_id ON public.automation_delivery_logs(user_id);

ALTER TABLE public.automation_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can insert own automation logs" ON public.automation_delivery_logs;
CREATE POLICY "Authenticated users can insert own automation logs"
ON public.automation_delivery_logs
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Users view own automation logs or admin views all" ON public.automation_delivery_logs;
CREATE POLICY "Users view own automation logs or admin views all"
ON public.automation_delivery_logs
FOR SELECT
TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin());

-- ============================================================================
-- 5. VIEW: public.v_usability_sus_summary
-- Menyajikan agregasi real-time SUS Score, jumlah responden, nilai minimum,
-- dan nilai maksimum yang dikelompokkan berdasarkan evaluator_role.
-- Tidak menghasilkan data dummy: jika belum ada responden, view mengembalikan 0 baris.
-- ============================================================================
CREATE OR REPLACE VIEW public.v_usability_sus_summary AS
SELECT
  evaluator_role,
  count(*)::integer AS respondent_count,
  round(avg(sus_score), 2) AS average_sus_score,
  round(min(sus_score), 2) AS min_sus_score,
  round(max(sus_score), 2) AS max_sus_score,
  count(*) FILTER (WHERE sus_score >= 70)::integer AS meeting_target_count
FROM public.usability_sus_responses
GROUP BY evaluator_role;
