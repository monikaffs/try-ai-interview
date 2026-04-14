/**
 * dashboard.js — Dashboard page logic
 * Depends on: supabase_client.js (window.supabase must be initialized first)
 */

// ==========================================
// SESSION GUARD
// If Supabase has no active session, send user to login.
// This works regardless of whether Flask session is set.
// ==========================================
async function guardDashboard() {
    const { data: { session } } = await window.supabase.auth.getSession();

    // if (!session) {
    //     // No Supabase session — not logged in
    //     window.location.href = '/login';
    //     return false;
    // }

    // Optional: if Flask session is missing but Supabase session exists,
    // re-sync silently so server-side rendering works correctly on reload.
    // We detect this by checking a hidden element Flask renders only when logged in.
    const flaskSessionEl = document.getElementById('flask-user-id');
    if (!flaskSessionEl || !flaskSessionEl.dataset.userId) {
        const user = session.user;
        await fetch('/api/set_session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: user.id,
                email: user.email,
                name: user.user_metadata?.full_name || user.email.split('@')[0]
            })
        });
        // Silently sync with Flask, but do NOT reload to avoid infinite loops
        // if cookies are blocked or session persistence fails.
        return true;
    }

    return true;
}

// ==========================================
// HISTORY TABLE FILTER
// ==========================================
function filterHistoryTable() {
    const input = document.getElementById('history-search');
    if (!input) return;
    const filter = input.value.toUpperCase();
    document.querySelectorAll('.history-row').forEach(row => {
        row.style.display = row.innerText.toUpperCase().includes(filter) ? '' : 'none';
    });
}

function filterHistoryStatus(status, btn) {
    document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.querySelectorAll('.history-row').forEach(row => {
        row.style.display = (status === 'all' || row.getAttribute('data-status') === status) ? '' : 'none';
    });
}

// ==========================================
// STATS & HISTORY FROM SUPABASE
// ==========================================
async function initDashboard() {
    // Guard first
    const ok = await guardDashboard();
    if (!ok) return;
    const { data, error } = await window.supabase.auth.getSession();

    const user = data?.session?.user;

    if (!user) {
        console.log("No user found");
        return;
    }


    // 1. Fetch interview sessions (with reports for score calc)
    const { data: sessions, error: sErr } = await window.supabase
        .from('interview_sessions')
        .select('status, interview_reports(technical_score, communication_score, confidence_score)')
        .eq('user_id', user.id);

    if (!sErr && sessions) {
        const completed = sessions.filter(s => s.status === 'completed');
        const inProgress = sessions.filter(s => s.status === 'in_progress');

        let grandTotal = 0;
        let countedReports = 0;

        completed.forEach(s => {
            const r = s.interview_reports && s.interview_reports[0];
            if (r) {
                const avg = (Number(r.technical_score || 0) + Number(r.communication_score || 0) + Number(r.confidence_score || 0)) / 3;
                grandTotal += avg;
                countedReports++;
            }
        });

        const avgScore = countedReports > 0 ? Math.round(grandTotal / countedReports) : 0;

        const set = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
        set('stat-total', sessions.length);
        set('stat-completed', completed.length);
        set('stat-pending', inProgress.length); // Mapped to "In Progress" in HTML
        set('stat-avg-score', avgScore > 0 ? avgScore + '%' : '--');
    }

    // 2. Fetch recent history (last 5)
    const { data: history, error: hErr } = await window.supabase
        .from('interview_sessions')
        .select(`
        id,
        started_at,
        status,
        custom_job_title,
        total_time_seconds,
        interview_reports (
            technical_score,
            communication_score,
            confidence_score,
            roadmap_items
        )
    `)
        .eq('user_id', user.id)
        .order('started_at', { ascending: false })
        .limit(5);

    const historyContainer = document.getElementById('recent-history-list');
    if (historyContainer && !hErr) {
        if (!history || history.length === 0) {
            historyContainer.innerHTML = '<p style="padding:20px; color:var(--text-dim);">No sessions yet.</p>';
        } else {
            historyContainer.innerHTML = history.map(h => {
                const report = h.interview_reports && h.interview_reports[0];

                const JOB_ID_MAP = {
                    'me-front': 'Meta', 'ms-full': 'Microsoft', 'g-back': 'Google',
                    's-front': 'Stripe', 'o-ml': 'OpenAI', 'a-back': 'Amazon',
                    't-ds': 'Tesla', 'ap-ios': 'Apple', 'n-devops': 'Netflix', 'c-sec': 'Cloudflare'
                };

                const TITLE_MAP = {
                    'iOS Developer': 'Apple',
                    'Frontend Developer': 'Stripe',
                    'Backend Developer': 'Amazon',
                    'ML Research Engineer': 'OpenAI',
                    'Senior Backend Engineer': 'Google',
                    'Data Scientist': 'Tesla',
                    'DevOps Engineer': 'Netflix',
                    'Security Engineer': 'Cloudflare'
                };

                let scoreDisplay = 'N/A';
                let role = h.custom_job_title || 'AI Interview';
                let company = JOB_ID_MAP[h.job_id] || TITLE_MAP[role] || 'AI Hire';
                
                if (report) {
                    const avg = (Number(report.technical_score || 0) + Number(report.communication_score || 0) + Number(report.confidence_score || 0)) / 3;
                    scoreDisplay = `${Math.round(avg)}%`;

                    // --- EXTRACT BRANDING FROM JSON METADATA ---
                    try {
                        const meta = (typeof report.roadmap_items === 'object') 
                            ? report.roadmap_items 
                            : JSON.parse(report.roadmap_items || '{}');
                        
                        company = meta.company_name || company;
                        if (meta.role_title) role = meta.role_title;
                    } catch (e) {
                        console.warn("[Dashboard] Metadata parse error:", e);
                    }
                }

                const date = h.started_at ? new Date(h.started_at).toLocaleDateString() : 'N/A';
                
                // --- REAL DATA STATUS MAPPING ---
                // 1. Check database status
                let displayStatus = h.status || 'in_progress';

                // 2. Safety Check: If a report exists, it IS completed
                if (report) displayStatus = 'completed';
                
                // Map 'in_progress' to 'ongoing' for CSS compatibility
                if (displayStatus === 'in_progress') displayStatus = 'ongoing';

                return `
                    <div class="history-row ${displayStatus}-state" data-status="${displayStatus}">
                        <div class="job-meta">
                            <span class="j-role">${role}</span>
                            <span class="j-company">${company}</span>
                        </div>
                        <div class="session-date" style="font-size:0.8rem; color:var(--text-dim);">${date}</div>
                        <div class="score-pill">${scoreDisplay}</div>
                        <div class="status-glow ${displayStatus}">
                            <span class="s-dot"></span>${displayStatus === 'ongoing' ? 'IN PROGRESS' : displayStatus.toUpperCase()}
                        </div>
                        <a href="/results?session_id=${h.id}" class="aurora-link-btn">View Report</a>
                    </div>`;
            }).join('');
        }
    }
}

document.addEventListener('DOMContentLoaded', initDashboard);
