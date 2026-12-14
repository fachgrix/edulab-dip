-- ============================================================================
-- EDULAB 2026 — FULL DATABASE REBUILD SCRIPT (1-CLICK SETUP)
-- File: supabase/FULL_REBUILD_EDULAB_DATABASE.sql
--
-- Jalankan SELURUH isi file ini di Supabase Dashboard -> SQL Editor -> New Query
-- pada project Supabase baru Anda.
--
-- Mencakup:
-- 1. Auth Profiles, User Roles & Auto-Trigger saat Register
-- 2. Program Beasiswa, Kriteria Penilaian (40/30/15/15%), & Rubrik
-- 3. Pendaftaran (applications, applicant_details, application_documents)
-- 4. Review & Seleksi (application_scores, selection_results) + RLS Ketat
-- 5. Supabase Storage Bucket (application-documents) + Storage Policies
-- 6. EduLab AI Chatbot (chat_sessions, chat_messages, chatbot_knowledge)
-- 7. Analytics Dashboard (summary_metrics, funnel_sources, monthly/daily, analytics_events)
-- 8. UCD & Evaluasi Usability (SUS, Feedback, Usability Testing, Automation Logs)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. PROFILES & USER ROLES + AUTO-SIGNUP TRIGGER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  email text,
  role text NOT NULL DEFAULT 'applicant' CHECK (role IN ('applicant', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'applicant' CHECK (role IN ('applicant', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE OR REPLACE FUNCTION public.handle_new_edulab_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    'applicant'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'applicant')
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_edulab ON auth.users;
CREATE TRIGGER on_auth_user_created_edulab
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_edulab_user();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own profile or admin views all" ON public.profiles;
CREATE POLICY "Users view own profile or admin views all"
ON public.profiles FOR SELECT TO authenticated
USING (auth.uid() = id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users view own role or admin views all" ON public.user_roles;
CREATE POLICY "Users view own role or admin views all"
ON public.user_roles FOR SELECT TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin());

-- ============================================================================
-- 2. SCHOLARSHIP PROGRAMS, SELECTION CRITERIA & SCORING RUBRICS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.scholarship_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'closed')),
  quota integer,
  registration_start timestamptz,
  registration_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.selection_criteria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.scholarship_programs(id) ON DELETE CASCADE,
  criterion_name text NOT NULL,
  description text,
  weight numeric(5,2) NOT NULL CHECK (weight > 0 AND weight <= 100),
  max_score numeric(6,2) NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scoring_rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  criterion_id uuid NOT NULL REFERENCES public.selection_criteria(id) ON DELETE CASCADE,
  education_level text,
  indicator_name text NOT NULL,
  description text,
  indicator_weight numeric(5,2) DEFAULT 100,
  max_score numeric(6,2) NOT NULL DEFAULT 100,
  score_rules jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.scholarship_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.selection_criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scoring_rubrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone authenticated reads published programs or admin reads all" ON public.scholarship_programs;
CREATE POLICY "Anyone authenticated reads published programs or admin reads all"
ON public.scholarship_programs FOR SELECT TO authenticated, anon
USING (status = 'published' OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Authenticated reads selection criteria" ON public.selection_criteria;
CREATE POLICY "Authenticated reads selection criteria"
ON public.selection_criteria FOR SELECT TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated reads scoring rubrics" ON public.scoring_rubrics;
CREATE POLICY "Authenticated reads scoring rubrics"
ON public.scoring_rubrics FOR SELECT TO authenticated
USING (true);

-- ============================================================================
-- 3. APPLICATIONS, APPLICANT DETAILS, DOCUMENTS, SCORES & SELECTION RESULTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id uuid REFERENCES public.scholarship_programs(id) ON DELETE SET NULL,
  registration_number text UNIQUE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'submitted', 'under_review', 'revision_required', 'verified', 'selected', 'rejected'
  )),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.applicant_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  full_name text,
  national_id text,
  birth_date date,
  gender text,
  phone text,
  address text,
  education_level text,
  institution_name text,
  major text,
  grade_or_gpa numeric(4,2),
  household_income numeric(14,2),
  family_members_count integer,
  motivation_essay text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  document_type text NOT NULL,
  file_name text NOT NULL,
  storage_path text NOT NULL,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  admin_note text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.application_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  criterion_id uuid NOT NULL REFERENCES public.selection_criteria(id) ON DELETE CASCADE,
  score numeric(6,2) NOT NULL CHECK (score >= 0),
  evaluator_note text,
  evaluated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS public.selection_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  total_score numeric(6,2) NOT NULL DEFAULT 0,
  decision text NOT NULL CHECK (decision IN ('selected', 'rejected')),
  admin_note text,
  published_at timestamptz,
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_applications_user_id ON public.applications(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications(status);
CREATE INDEX IF NOT EXISTS idx_applicant_details_app_id ON public.applicant_details(application_id);
CREATE INDEX IF NOT EXISTS idx_app_documents_app_id ON public.application_documents(application_id);
CREATE INDEX IF NOT EXISTS idx_app_scores_app_id ON public.application_scores(application_id);
CREATE INDEX IF NOT EXISTS idx_selection_results_app_id ON public.selection_results(application_id);

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applicant_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.selection_results ENABLE ROW LEVEL SECURITY;

-- RLS: applications
DROP POLICY IF EXISTS "Participants manage own applications" ON public.applications;
CREATE POLICY "Participants manage own applications"
ON public.applications FOR ALL TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin())
WITH CHECK (auth.uid() = user_id OR public.is_edulab_admin());

-- RLS: applicant_details
DROP POLICY IF EXISTS "Participants manage own applicant details" ON public.applicant_details;
CREATE POLICY "Participants manage own applicant details"
ON public.applicant_details FOR ALL TO authenticated
USING (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.applications a
    WHERE a.id = applicant_details.application_id AND a.user_id = auth.uid()
  )
)
WITH CHECK (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.applications a
    WHERE a.id = applicant_details.application_id AND a.user_id = auth.uid()
  )
);

-- RLS: application_documents
DROP POLICY IF EXISTS "Participants manage own documents and admin reviews all" ON public.application_documents;
CREATE POLICY "Participants manage own documents and admin reviews all"
ON public.application_documents FOR ALL TO authenticated
USING (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.applications a
    WHERE a.id = application_documents.application_id AND a.user_id = auth.uid()
  )
)
WITH CHECK (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.applications a
    WHERE a.id = application_documents.application_id AND a.user_id = auth.uid()
  )
);

-- RLS: application_scores (Admin only)
DROP POLICY IF EXISTS "Admins manage application scores" ON public.application_scores;
CREATE POLICY "Admins manage application scores"
ON public.application_scores FOR ALL TO authenticated
USING (public.is_edulab_admin())
WITH CHECK (public.is_edulab_admin());

-- RLS: selection_results (Admin full access; Participant SELECT ONLY own & published_at IS NOT NULL)
DROP POLICY IF EXISTS "Admins manage selection results" ON public.selection_results;
CREATE POLICY "Admins manage selection results"
ON public.selection_results FOR ALL TO authenticated
USING (public.is_edulab_admin())
WITH CHECK (public.is_edulab_admin());

DROP POLICY IF EXISTS "Participants view own published selection results" ON public.selection_results;
CREATE POLICY "Participants view own published selection results"
ON public.selection_results FOR SELECT TO authenticated
USING (
  published_at IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.applications a
    WHERE a.id = selection_results.application_id
      AND a.user_id = auth.uid()
  )
);

-- ============================================================================
-- 4. SUPABASE STORAGE BUCKET (application-documents) & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'application-documents',
  'application-documents',
  false,
  5242880,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Participants upload own documents" ON storage.objects;
CREATE POLICY "Participants upload own documents"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'application-documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Participants update own documents" ON storage.objects;
CREATE POLICY "Participants update own documents"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'application-documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Participants view own documents or admin views all" ON storage.objects;
CREATE POLICY "Participants view own documents or admin views all"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'application-documents'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR public.is_edulab_admin()
  )
);

-- ============================================================================
-- 5. EDULAB AI CHATBOT TABLES (WF-01)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text DEFAULT 'Percakapan EduLab AI',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chatbot_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chatbot_knowledge ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own chat sessions" ON public.chat_sessions;
CREATE POLICY "Users manage own chat sessions"
ON public.chat_sessions FOR ALL TO authenticated
USING (auth.uid() = user_id OR public.is_edulab_admin())
WITH CHECK (auth.uid() = user_id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Users view own chat messages" ON public.chat_messages;
CREATE POLICY "Users view own chat messages"
ON public.chat_messages FOR ALL TO authenticated
USING (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.chat_sessions s
    WHERE s.id = chat_messages.session_id AND s.user_id = auth.uid()
  )
)
WITH CHECK (
  public.is_edulab_admin()
  OR EXISTS (
    SELECT 1 FROM public.chat_sessions s
    WHERE s.id = chat_messages.session_id AND s.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "Authenticated reads chatbot knowledge" ON public.chatbot_knowledge;
CREATE POLICY "Authenticated reads chatbot knowledge"
ON public.chatbot_knowledge FOR SELECT TO authenticated, anon
USING (true);

-- ============================================================================
-- 6. ANALYTICS DASHBOARD TABLES & VISITOR TRACKING
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.summary_metrics (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_name text NOT NULL,
  period text NOT NULL UNIQUE,
  generated_by text NOT NULL,
  total_pengunjung integer NOT NULL,
  total_daftar integer NOT NULL,
  total_test integer NOT NULL,
  total_daftar_ulang integer NOT NULL,
  total_berkuliah integer NOT NULL,
  funnel_stages jsonb NOT NULL,
  funnel_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.funnel_sources (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period text NOT NULL REFERENCES public.summary_metrics(period) ON DELETE CASCADE,
  name text NOT NULL,
  pengunjung integer NOT NULL,
  daftar integer NOT NULL,
  test integer NOT NULL,
  daftar_ulang integer NOT NULL,
  berkuliah integer NOT NULL,
  conversion_rate numeric(6,2) NOT NULL,
  drop_off numeric(6,2) NOT NULL,
  progression_rates jsonb NOT NULL DEFAULT '{}'::jsonb,
  attrition_rates jsonb NOT NULL DEFAULT '{}'::jsonb,
  ranking integer NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period, name)
);

CREATE TABLE IF NOT EXISTS public.monthly_channel_traffic (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period text NOT NULL REFERENCES public.summary_metrics(period) ON DELETE CASCADE,
  month_order smallint NOT NULL,
  month text NOT NULL,
  google_ads integer NOT NULL,
  instagram integer NOT NULL,
  twitter_x integer NOT NULL,
  website integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period, month_order)
);

CREATE TABLE IF NOT EXISTS public.daily_channel_traffic (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  date date NOT NULL,
  channel text NOT NULL,
  pengunjung integer NOT NULL,
  daftar integer NOT NULL,
  test integer NOT NULL,
  daftar_ulang integer NOT NULL,
  berkuliah integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (date, channel)
);

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name text NOT NULL,
  visitor_id uuid,
  session_id uuid,
  page_path text,
  page_name text,
  source text,
  medium text,
  campaign text,
  utm_source text,
  referrer_domain text,
  device_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.summary_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funnel_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_channel_traffic ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_channel_traffic ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read summary metrics" ON public.summary_metrics;
CREATE POLICY "Allow read summary metrics" ON public.summary_metrics FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow read funnel sources" ON public.funnel_sources;
CREATE POLICY "Allow read funnel sources" ON public.funnel_sources FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow read monthly traffic" ON public.monthly_channel_traffic;
CREATE POLICY "Allow read monthly traffic" ON public.monthly_channel_traffic FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow read daily traffic" ON public.daily_channel_traffic;
CREATE POLICY "Allow read daily traffic" ON public.daily_channel_traffic FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow insert analytics events" ON public.analytics_events;
CREATE POLICY "Allow insert analytics events" ON public.analytics_events FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins read analytics events" ON public.analytics_events;
CREATE POLICY "Admins read analytics events" ON public.analytics_events FOR SELECT TO authenticated USING (public.is_edulab_admin());

-- ============================================================================
-- 7. UCD & USABILITY EVALUATION + AUTOMATION LOGS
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

CREATE TABLE IF NOT EXISTS public.usability_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  evaluator_role text NOT NULL CHECK (evaluator_role IN ('participant', 'admin')),
  category text NOT NULL CHECK (category IN ('difficulty', 'ui_bug', 'confusing_section', 'suggestion')),
  page_context text NOT NULL DEFAULT 'home',
  severity text NOT NULL DEFAULT 'low' CHECK (severity IN ('low', 'medium', 'high')),
  description text NOT NULL CHECK (char_length(trim(description)) >= 10),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS public.automation_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_code text NOT NULL CHECK (workflow_code IN ('WF-02', 'WF-03', 'WF-04', 'WF-05', 'WF-06')),
  event_type text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  application_id uuid,
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'sent', 'failed', 'skipped_duplicate', 'queued_local')),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  response_status integer,
  error_message text,
  payload_summary jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.usability_sus_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usability_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usability_test_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users insert own SUS" ON public.usability_sus_responses;
CREATE POLICY "Users insert own SUS" ON public.usability_sus_responses FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users view own SUS or admin views all" ON public.usability_sus_responses;
CREATE POLICY "Users view own SUS or admin views all" ON public.usability_sus_responses FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Users insert own feedback" ON public.usability_feedback;
CREATE POLICY "Users insert own feedback" ON public.usability_feedback FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users view own feedback or admin views all" ON public.usability_feedback;
CREATE POLICY "Users view own feedback or admin views all" ON public.usability_feedback FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_edulab_admin());
DROP POLICY IF EXISTS "Admins update feedback" ON public.usability_feedback;
CREATE POLICY "Admins update feedback" ON public.usability_feedback FOR UPDATE TO authenticated USING (public.is_edulab_admin()) WITH CHECK (public.is_edulab_admin());

DROP POLICY IF EXISTS "Users insert own usability test" ON public.usability_test_sessions;
CREATE POLICY "Users insert own usability test" ON public.usability_test_sessions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users view own usability test or admin views all" ON public.usability_test_sessions;
CREATE POLICY "Users view own usability test or admin views all" ON public.usability_test_sessions FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_edulab_admin());

DROP POLICY IF EXISTS "Users insert own automation logs" ON public.automation_delivery_logs;
CREATE POLICY "Users insert own automation logs" ON public.automation_delivery_logs FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id OR public.is_edulab_admin());
DROP POLICY IF EXISTS "Users view own automation logs or admin views all" ON public.automation_delivery_logs;
CREATE POLICY "Users view own automation logs or admin views all" ON public.automation_delivery_logs FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_edulab_admin());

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

-- ============================================================================
-- 8. SEED DATA: PROGRAM BEASISWA EDULAB 2026, KRITERIA, RUBRIK, CHATBOT & ANALYTICS
-- ============================================================================
DO $$
DECLARE
  v_prog_id uuid;
  v_crit_ekonomi uuid;
  v_crit_akademik uuid;
  v_crit_nonakad uuid;
  v_crit_motivasi uuid;
BEGIN
  SELECT id INTO v_prog_id FROM public.scholarship_programs WHERE name = 'Beasiswa EduLab 2026' LIMIT 1;
  IF v_prog_id IS NULL THEN
    INSERT INTO public.scholarship_programs (name, description, status, quota)
    VALUES (
      'Beasiswa EduLab 2026',
      'Program dukungan pendidikan perguruan tinggi dengan seleksi objektif berbasis kondisi ekonomi (40%), prestasi akademik (30%), prestasi nonakademik (15%), dan motivasi belajar (15%).',
      'published',
      50
    )
    RETURNING id INTO v_prog_id;

    INSERT INTO public.selection_criteria (program_id, criterion_name, description, weight, max_score)
    VALUES (v_prog_id, 'Kondisi Ekonomi Keluarga', 'Penilaian berdasarkan penghasilan orang tua/wali dan jumlah tanggungan keluarga.', 40, 100)
    RETURNING id INTO v_crit_ekonomi;

    INSERT INTO public.selection_criteria (program_id, criterion_name, description, weight, max_score)
    VALUES (v_prog_id, 'Prestasi Akademik', 'Penilaian berdasarkan IPK dan rekam jejak akademik pada transkrip nilai.', 30, 100)
    RETURNING id INTO v_crit_akademik;

    INSERT INTO public.selection_criteria (program_id, criterion_name, description, weight, max_score)
    VALUES (v_prog_id, 'Prestasi Nonakademik', 'Penilaian berdasarkan pengalaman organisasi, kompetisi, dan sertifikat pendukung.', 15, 100)
    RETURNING id INTO v_crit_nonakad;

    INSERT INTO public.selection_criteria (program_id, criterion_name, description, weight, max_score)
    VALUES (v_prog_id, 'Motivasi Belajar', 'Penilaian berdasarkan kualitas esai motivasi dan rencana studi peserta.', 15, 100)
    RETURNING id INTO v_crit_motivasi;

    INSERT INTO public.scoring_rubrics (criterion_id, education_level, indicator_name, description, max_score, score_rules) VALUES
      (v_crit_ekonomi, 'ALL', 'Penghasilan & Tanggungan Keluarga', 'Semakin membutuhkan dukungan ekonomi, semakin tinggi skor.', 100, '[{"range":"<= Rp 2.500.000","score":90},{"range":"Rp 2.500.001 - Rp 5.000.000","score":70},{"range":"> Rp 5.000.000","score":45}]'::jsonb),
      (v_crit_akademik, 'ALL', 'Indeks Prestasi Kumulatif (IPK)', 'Evaluasi konsistensi nilai akademik mahasiswa.', 100, '[{"range":"IPK >= 3.75","score":95},{"range":"IPK 3.50 - 3.74","score":85},{"range":"IPK 3.25 - 3.49","score":75}]'::jsonb),
      (v_crit_nonakad, 'ALL', 'Keaktifan Organisasi & Prestasi', 'Bukti sertifikat kejuaraan atau kepengurusan organisasi.', 100, '[{"range":"Nasional/Internasional","score":95},{"range":"Regional/Kampus","score":80},{"range":"Partisipasi Aktif","score":65}]'::jsonb),
      (v_crit_motivasi, 'ALL', 'Kualitas Esai Motivasi', 'Kejelasan visi akademik, dampak sosial, dan pemanfaatan beasiswa.', 100, '[{"range":"Sangat Terstruktur & Konkret","score":95},{"range":"Cukup Jelas","score":75},{"range":"Umum / Singkat","score":55}]'::jsonb);
  END IF;
END $$;

-- Seed Chatbot Knowledge Base
INSERT INTO public.chatbot_knowledge (category, title, content)
SELECT 'beasiswa', 'Program Beasiswa EduLab 2026', 'Beasiswa EduLab 2026 adalah program dukungan pendidikan bagi mahasiswa perguruan tinggi (D3/D4/S1) dengan bobot seleksi: Kondisi Ekonomi Keluarga 40%, Prestasi Akademik 30%, Prestasi Nonakademik 15%, dan Motivasi Belajar 15%.'
WHERE NOT EXISTS (SELECT 1 FROM public.chatbot_knowledge WHERE title = 'Program Beasiswa EduLab 2026');

INSERT INTO public.chatbot_knowledge (category, title, content)
SELECT 'dokumen', '5 Dokumen Persyaratan Wajib', 'Peserta wajib menyiapkan dan mengunggah 5 dokumen: KTP, Kartu Keluarga (KK), Bukti Penghasilan Orang Tua/Wali, Transkrip Nilai Akademik, dan Sertifikat Prestasi (opsional).'
WHERE NOT EXISTS (SELECT 1 FROM public.chatbot_knowledge WHERE title = '5 Dokumen Persyaratan Wajib');

-- Seed Analytics Dashboard (from supabase_schema.sql)
INSERT INTO public.summary_metrics (project_name, period, generated_by, total_pengunjung, total_daftar, total_test, total_daftar_ulang, total_berkuliah, funnel_stages, funnel_data)
VALUES ('EduLab Analytics', '2025', 'Frontend Dashboard System', 1000, 415, 208, 104, 51, '["Pengunjung", "Daftar", "Test", "Daftar Ulang", "Berkuliah"]'::jsonb, '[1000, 415, 208, 104, 51]'::jsonb)
ON CONFLICT (period) DO NOTHING;

INSERT INTO public.funnel_sources (period, name, pengunjung, daftar, test, daftar_ulang, berkuliah, conversion_rate, drop_off, progression_rates, attrition_rates, ranking, status) VALUES
('2025', 'Google Ads', 256, 103, 52, 26, 14, 5.47, 94.53, '{"pengunjung_to_daftar":40.2,"daftar_to_test":50.5,"test_to_daftar_ulang":50.0,"daftar_ulang_to_berkuliah":53.8}'::jsonb, '{"pengunjung_to_daftar":59.8,"daftar_to_test":49.5,"test_to_daftar_ulang":50.0,"daftar_ulang_to_berkuliah":46.2}'::jsonb, 1, 'Top'),
('2025', 'Instagram', 266, 111, 55, 28, 14, 5.26, 94.74, '{"pengunjung_to_daftar":41.7,"daftar_to_test":49.5,"test_to_daftar_ulang":50.9,"daftar_ulang_to_berkuliah":50.0}'::jsonb, '{"pengunjung_to_daftar":58.3,"daftar_to_test":50.5,"test_to_daftar_ulang":49.1,"daftar_ulang_to_berkuliah":50.0}'::jsonb, 2, 'Stable'),
('2025', 'Twitter/X', 227, 94, 47, 23, 10, 4.41, 95.59, '{"pengunjung_to_daftar":41.4,"daftar_to_test":50.0,"test_to_daftar_ulang":48.9,"daftar_ulang_to_berkuliah":43.5}'::jsonb, '{"pengunjung_to_daftar":58.6,"daftar_to_test":50.0,"test_to_daftar_ulang":51.1,"daftar_ulang_to_berkuliah":56.5}'::jsonb, 4, 'Alert'),
('2025', 'Website', 251, 107, 54, 27, 13, 5.18, 94.82, '{"pengunjung_to_daftar":42.6,"daftar_to_test":50.5,"test_to_daftar_ulang":50.0,"daftar_ulang_to_berkuliah":48.1}'::jsonb, '{"pengunjung_to_daftar":57.4,"daftar_to_test":49.5,"test_to_daftar_ulang":50.0,"daftar_ulang_to_berkuliah":51.9}'::jsonb, 3, 'Stable')
ON CONFLICT (period, name) DO NOTHING;

INSERT INTO public.monthly_channel_traffic (period, month_order, month, google_ads, instagram, twitter_x, website) VALUES
('2025', 1, 'Jan', 19, 18, 23, 18), ('2025', 2, 'Feb', 25, 22, 23, 20), ('2025', 3, 'Mar', 14, 16, 14, 16),
('2025', 4, 'Apr', 18, 23, 21, 29), ('2025', 5, 'May', 29, 23, 24, 20), ('2025', 6, 'Jun', 29, 13, 15, 27),
('2025', 7, 'Jul', 12, 25, 17, 21), ('2025', 8, 'Aug', 24, 26, 23, 31), ('2025', 9, 'Sep', 19, 27, 15, 21),
('2025', 10, 'Oct', 24, 26, 15, 14), ('2025', 11, 'Nov', 15, 21, 21, 15), ('2025', 12, 'Dec', 28, 26, 16, 19)
ON CONFLICT (period, month_order) DO NOTHING;

INSERT INTO public.daily_channel_traffic (date, channel, pengunjung, daftar, test, daftar_ulang, berkuliah) VALUES
('2025-12-25', 'Google Ads', 1, 1, 1, 0, 0), ('2025-12-25', 'Instagram', 1, 0, 0, 0, 0), ('2025-12-25', 'Twitter/X', 1, 0, 0, 0, 0), ('2025-12-25', 'Website', 0, 0, 0, 0, 0),
('2025-12-26', 'Google Ads', 1, 1, 0, 0, 0), ('2025-12-26', 'Instagram', 1, 1, 0, 0, 0), ('2025-12-26', 'Twitter/X', 0, 0, 0, 0, 0), ('2025-12-26', 'Website', 1, 0, 0, 0, 0),
('2025-12-27', 'Google Ads', 1, 0, 0, 0, 0), ('2025-12-27', 'Instagram', 1, 0, 0, 0, 0), ('2025-12-27', 'Twitter/X', 1, 1, 1, 0, 0), ('2025-12-27', 'Website', 0, 0, 0, 0, 0),
('2025-12-28', 'Google Ads', 1, 1, 1, 1, 0), ('2025-12-28', 'Instagram', 1, 1, 1, 1, 0), ('2025-12-28', 'Twitter/X', 0, 0, 0, 0, 0), ('2025-12-28', 'Website', 1, 0, 0, 0, 0),
('2025-12-29', 'Google Ads', 1, 0, 0, 0, 0), ('2025-12-29', 'Instagram', 1, 0, 0, 0, 0), ('2025-12-29', 'Twitter/X', 1, 0, 0, 0, 0), ('2025-12-29', 'Website', 0, 0, 0, 0, 0),
('2025-12-30', 'Google Ads', 1, 1, 0, 0, 0), ('2025-12-30', 'Instagram', 1, 1, 0, 0, 0), ('2025-12-30', 'Twitter/X', 0, 0, 0, 0, 0), ('2025-12-30', 'Website', 1, 1, 0, 0, 0),
('2025-12-31', 'Google Ads', 1, 0, 0, 0, 0), ('2025-12-31', 'Instagram', 0, 0, 0, 0, 0), ('2025-12-31', 'Twitter/X', 1, 1, 0, 0, 0), ('2025-12-31', 'Website', 1, 0, 0, 0, 0)
ON CONFLICT (date, channel) DO NOTHING;
