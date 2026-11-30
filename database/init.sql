-- AuraAttend Smart Classroom Attendance System (v4 - Real-Time Presence Duration & Intervals)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Users / Profiles
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    supabase_uid UUID UNIQUE,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255),
    full_name VARCHAR(150) NOT NULL,
    role VARCHAR(20) NOT NULL,
    designation VARCHAR(120),
    department VARCHAR(120),
    identifier_code VARCHAR(50) UNIQUE NOT NULL,
    phone VARCHAR(30),
    avatar_url TEXT,
    qualification VARCHAR(150),
    experience_years INTEGER,
    office_room VARCHAR(60),
    specialization VARCHAR(180),
    joined_date DATE DEFAULT CURRENT_DATE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Classes / Courses
CREATE TABLE IF NOT EXISTS classes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_code VARCHAR(30) NOT NULL,
    course_name VARCHAR(150) NOT NULL,
    department VARCHAR(120) NOT NULL,
    semester VARCHAR(30) NOT NULL DEFAULT '5th Sem',
    academic_year VARCHAR(40) NOT NULL DEFAULT '2026-27 - Odd',
    slot_type VARCHAR(20) NOT NULL DEFAULT 'Theory',
    room_number VARCHAR(30) NOT NULL,
    camera_id VARCHAR(50) NOT NULL,
    schedule_label VARCHAR(120) NOT NULL,
    teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (course_code, slot_type, semester)
);

-- 3. Student Class Enrollments
CREATE TABLE IF NOT EXISTS class_enrollments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    class_id UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrolled_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (class_id, student_id)
);

-- 4. Student Approval Requests
CREATE TABLE IF NOT EXISTS student_approval_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    identifier_code VARCHAR(50) NOT NULL,
    department VARCHAR(120) NOT NULL,
    designation VARCHAR(120) DEFAULT 'Undergraduate Student',
    phone VARCHAR(30),
    target_class_id UUID REFERENCES classes(id) ON DELETE SET NULL,
    requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'pending_admin_approval',
    rejection_reason TEXT,
    created_student_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ
);

-- 5. Facial Biometric Embeddings
CREATE TABLE IF NOT EXISTS face_embeddings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pose_label VARCHAR(40) DEFAULT 'frontal',
    embedding vector(512) NOT NULL,
    encrypted_backup TEXT,
    model_version VARCHAR(50) DEFAULT 'insightface_buffalo_l_arcface',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_embeddings_hnsw
    ON face_embeddings USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- 6. Attendance Sessions (Periods)
CREATE TABLE IF NOT EXISTS attendance_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    class_id UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    camera_id VARCHAR(50) NOT NULL,
    session_date DATE NOT NULL DEFAULT CURRENT_DATE,
    slot_number INTEGER NOT NULL DEFAULT 1,
    period_label VARCHAR(60) NOT NULL,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    status VARCHAR(40) NOT NULL DEFAULT 'live',
    teacher_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    accepted_at TIMESTAMPTZ,
    teacher_notes TEXT
);

-- 7. Individual Attendance Records (with Real-Time Presence Duration & From-To Intervals)
CREATE TABLE IF NOT EXISTS attendance_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(30) NOT NULL DEFAULT 'present',
    check_in_time TIMESTAMPTZ DEFAULT NOW(),
    last_seen_time TIMESTAMPTZ,
    presence_seconds INTEGER NOT NULL DEFAULT 0,
    presence_intervals JSONB NOT NULL DEFAULT '[]'::jsonb,
    confidence_score REAL DEFAULT 0.0,
    liveness_score REAL DEFAULT 0.0,
    camera_id VARCHAR(50),
    verification_method VARCHAR(40) DEFAULT 'ai_auto',
    snapshot_b64 TEXT,
    verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (session_id, student_id)
);

-- 8. Student Attendance Enquiries
CREATE TABLE IF NOT EXISTS attendance_enquiries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    class_id UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    teacher_remark TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    UNIQUE (student_id, session_id)
);

-- 9. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(20),
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id UUID,
    details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_classes_semester ON classes(semester);
CREATE INDEX IF NOT EXISTS idx_sessions_class_date ON attendance_sessions(class_id, session_date);
CREATE INDEX IF NOT EXISTS idx_records_student ON attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_records_session ON attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_approvals_status ON student_approval_requests(status);
CREATE INDEX IF NOT EXISTS idx_enquiries_teacher ON attendance_enquiries(teacher_id, status);
CREATE INDEX IF NOT EXISTS idx_enquiries_student ON attendance_enquiries(student_id);
