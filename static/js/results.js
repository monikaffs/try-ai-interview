/**
 * results.js — AI Hire Performance Report Driver
 *
 * Fetches the interview_reports row for the given session_id.
 * Parses the roadmap_items JSON column which now contains:
 *   { qa_breakdown: [...], verdict: "...", avg_score: X }
 *
 * Renders:
 *   1. Overall score ring (avg_score / 10 → out of 10, displayed as /10)
 *   2. Final verdict badge (Strong / Average / Needs Improvement)
 *   3. Competency metric bars (Technical, Communication, Relevance)
 *   4. Per-question Q&A cards with score badges and feedback
 *   5. AI behavioral insight summary
 */

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initReport);
} else {
    initReport();
}

async function initReport() {
    const urlParams = new URLSearchParams(window.location.search);
    const sessionId = urlParams.get('session_id') || urlParams.get('session');

    const loadingEl = document.getElementById('results-loading');
    const contentEl = document.getElementById('results-content');
    const tokenEl = document.getElementById('session-token-display');

    // MODE A: HISTORY LIST (No session ID in URL)
    if (!sessionId) {
        console.log('[Results] No session ID. Showing history list.');
        // Hide individual report sections
        if (contentEl) contentEl.style.display = 'none';
        const heroSection = document.getElementById('hero-section');
        const verdictSection = document.getElementById('verdict-section');
        if (heroSection) heroSection.style.display = 'none';
        if (verdictSection) verdictSection.style.display = 'none';

        // Load the list of all past reports
        initGlobalAnalytics(loadingEl, contentEl);
        return;
    }

    // MODE B: INDIVIDUAL REPORT (Session ID exists)
    console.log("[Results] Loading specific report:", sessionId);

    try {
        let reportData = null;

        // 1. Try LocalStorage first (for instant speed after interview)
        const localData = localStorage.getItem('latest_interview_report');
        if (localData) {
            const parsed = JSON.parse(localData);
            if (parsed.session_id === sessionId) {
                console.log('[Results] Loaded from LocalStorage');
                reportData = parsed;
            }
        }

        // 2. Fallback to Supabase (The "Permanent" source)
        if (!reportData) {
            console.log('[Results] Fetching from Supabase...');
            const { data: dbReport, error: fetchErr } = await window.supabase
                .from('interview_reports')
                .select(`
                    *,
                    interview_sessions (
                        total_time_seconds,
                        custom_job_title,
                        jobs (title, company)
                    )
                `)
                .eq('session_id', sessionId)
                .maybeSingle();

            if (dbReport) {
                reportData = dbReport;
            }
        }

        if (reportData) {
            renderFullReport(reportData);
            // Display session token for the user
            if (tokenEl) {
                tokenEl.style.display = 'block';
                tokenEl.innerHTML = `Session: <strong style="color:var(--accent);">#${sessionId.substring(0, 8).toUpperCase()}</strong>`;
            }
        } else {
            throw new Error("We couldn't find a report for this session.");
        }

    } catch (err) {
        console.error('[Results] Load Error:', err);
        showError(loadingEl, err.message);
    }
}
//     try {
//         const parsed = JSON.parse(localData);
//         if (parsed && parsed.session_id) {
//             console.log('[Results] Found latest report in localStorage, redirecting...');
//             window.location.href = `/results?session_id=${parsed.session_id}`;
//             return;
//         }
//     } catch (e) { }
// }

// // 2. Try fetching the most recent session from DB
// try {
//     const { data: { user } } = await window.supabase.auth.getUser();
//     if (user) {
//         const { data: latestSession } = await window.supabase
//             .from('interview_sessions')
//             .select('id')
//             .eq('user_id', user.id)
//             .order('started_at', { ascending: false })
//             .limit(1)
//             .maybeSingle();

//         if (latestSession) {
//             console.log('[Results] Redirecting to latest session:', latestSession.id);
//             window.location.href = `/results?session_id=${latestSession.id}`;
//             return;
//         }
//     }
// } catch (e) { console.warn('[Results] Could not fetch latest session:', e); }

// --- STEP 1: CHECK LOCALSTORAGE (Only for specific session recovery) ---
//     if (sessionId) {
//         const localData = localStorage.getItem('latest_interview_report');
//         if (localData) {
//             try {
//                 const parsed = JSON.parse(localData);
//                 // Only use it if it matches the current session in URL
//                 if (parsed.session_id === sessionId) {
//                     console.log('[Results] Loading matching report from localStorage');
//                     renderFullReport(parsed);
//                     return;
//                 }
//             } catch (e) {
//                 console.warn('[Results] LocalStorage parse error:', e);
//             }
//         }
//     }
//     // 3. No data at all
//     if (loadingEl) {
//         loadingEl.innerHTML = `<div style="text-align:center;padding:60px;color:var(--text-dim)">
//             <i class="fas fa-clipboard-list" style="font-size:3rem;margin-bottom:20px;display:block;opacity:0.3"></i>
//             <h3 style="color:white;margin-bottom:10px">No Report Found</h3>
//             <p>Complete an interview first to see your results.</p>
//             <a href="/explore" style="display:inline-block;margin-top:20px;padding:12px 24px;background:var(--accent);color:white;border-radius:12px;text-decoration:none;font-weight:700;">Start an Interview</a>
//         </div>`;
//     }
//     return;
// }

// Display short hash of session ID (First 8 chars)
if (tokenEl) {
    const shortHash = sessionId.substring(0, 8).toUpperCase();

    // Try to get name from the highlight span rendered by Flask, fallback to 'User'
    const nameEl = document.querySelector('.welcome-text .highlight');
    const userName = nameEl ? nameEl.innerText.trim() : 'Candidate';

    tokenEl.style.display = 'block';
    tokenEl.innerHTML = `Session: <strong style="color:var(--accent);">#${shortHash}</strong> | User: <strong style="color:var(--accent);">${userName}</strong>`;
}

try {
    let reportToRender = null;

    // --- STEP 1: PRIORITIZE SUPABASE (Persistence) ---
    if (sessionId) {
        console.log('[Results] Fetching from Supabase for session:', sessionId);
        const { data: report, error: fetchErr } = await window.supabase
            .from('interview_reports')
            .select(`
                    *,
                    interview_sessions (
                        total_time_seconds,
                        custom_job_title,
                        status
                    )
                `)
            .eq('session_id', sessionId)
            .maybeSingle();

        if (fetchErr) console.warn('[Results] Supabase fetch error:', fetchErr);

        if (report) {
            console.log('[Results] Report found in database.');
            reportToRender = report;
        }
    }

    // --- STEP 2: FALLBACK TO LOCALSTORAGE (Instant/Recent) ---
    if (!reportToRender) {
        const localData = localStorage.getItem('latest_interview_report');
        if (localData) {
            try {
                const parsed = JSON.parse(localData);
                // Match by sessionId if possible. If the old data is missing a session_id entirely, accept it anyway.
                if (!sessionId || parsed.session_id === sessionId || !parsed.session_id) {
                    console.log('[Results] Falling back to localStorage data.');
                    reportToRender = parsed;
                }
            } catch (e) {
                console.warn('[Results] LocalStorage parse error:', e);
            }
        }
    }

    // --- STEP 3: RENDER OR ERROR ---
    if (reportToRender) {
        renderFullReport(reportToRender);
        // Initialize the bottom global analytics section (Cumulative Score & History)
        initGlobalAnalytics(null, null);
    } else {
        throw new Error('Could not find report data in database or local storage.');
    }

} catch (err) {
    console.error('[Results] Page Load Error:', err);
    showError(loadingEl, err.message || 'Failed to load report.');
}


/** 
 * Modular rendering function to handle both localStorage and Supabase data sources
 */
function renderFullReport(report) {
    console.log('[Results] Rendering report:', report);

    // --- PARSE ROADMAP_ITEMS ---
    let qaBreakdown = [];
    let verdict = null;
    let avgScore = null;

    const raw = report.roadmap_items;
    try {
        if (!raw) throw new Error("No roadmap_items found");
        // Handle both parsed objects (localStorage) and raw JSON/strings (Supabase)
        const parsed = (typeof raw === 'object') ? raw : JSON.parse(raw);
        if (parsed && parsed.qa_breakdown) {
            qaBreakdown = parsed.qa_breakdown;
            verdict = parsed.verdict;
            avgScore = parsed.avg_score;
        } else {
            throw new Error("Invalid roadmap_items structure");
        }
    } catch (e) {
        // Fallback: If roadmap_items fails, try direct keys (useful for localStorage objects)
        if (report.qa_breakdown) {
            qaBreakdown = report.qa_breakdown;
            verdict = report.verdict;
            avgScore = report.avg_score;
        } else {
            console.error('[Results] Data parse error:', e);
            // Default to empty if everything fails
            qaBreakdown = [];
        }
    }

    // --- SCORES ---
    const tScore = Number(report.technical_score || 0);
    const cScore = Number(report.communication_score || 0);
    const rScore = Number(report.confidence_score || 0);

    // CALCULATE OVERALL ON THE FLY (Standard 0-10 Scale)
    const oScore = (tScore + cScore + rScore) / 3;
    const displayScore = (avgScore !== null && avgScore !== undefined)
        ? Number(avgScore)
        : parseFloat(oScore.toFixed(1));

    // --- EXTRACT METADATA ---
    const session = report.interview_sessions;

    // Check roadmap_items JSON for deep-stored branding first
    let meta = {};
    try {
        const raw = report.roadmap_items;
        meta = (typeof raw === 'object') ? raw : JSON.parse(raw || '{}');
    } catch (e) { }

    const metaCompany = meta.company_name || meta.company || (meta.original && meta.original.company_name);
    const metaRole = meta.role_title || meta.role || (meta.original && meta.original.role_title);

    const roleTitle = metaRole || session?.jobs?.title || session?.custom_job_title || report.role_title || 'AI Evaluation';
    const company = metaCompany || session?.jobs?.company || report.company_name || 'AI Hire';
    const duration = session?.total_time_seconds || report.seconds_elapsed || 0;

    // UI Updates
    const loadingEl = document.getElementById('results-loading');
    const contentEl = document.getElementById('results-content');

    if (loadingEl) loadingEl.style.display = 'none';
    if (contentEl) contentEl.style.display = 'block';

    // Populate NEW Horizontal Card
    const roleEl = document.getElementById('display-role');
    const compEl = document.getElementById('display-company');
    const timeEl = document.getElementById('display-duration');
    const scoreEl = document.getElementById('overall-score-text');

    if (roleEl) roleEl.innerText = roleTitle;
    if (compEl) compEl.innerText = company;
    if (timeEl) {
        const m = Math.floor(duration / 60);
        const s = duration % 60;
        timeEl.innerText = `${m} mins ${s} sec`;
    }
    if (scoreEl) scoreEl.innerHTML = `${displayScore.toFixed(1)}<span>/10</span>`;

    // Render Components
    const ringEl = document.getElementById('main-score-ring');
    if (ringEl) animateScoreRing(displayScore, ringEl);

    renderVerdict(verdict, displayScore);

    animateBar('bar-technical', 'val-technical', tScore);
    animateBar('bar-communication', 'val-communication', cScore);
    animateBar('bar-confidence', 'val-confidence', rScore);

    renderQACards(qaBreakdown);

    const summaryEl = document.getElementById('ai-summary-text');
    if (summaryEl) {
        summaryEl.innerText = report.feedback_summary
            || 'Session evaluated successfully. See breakdown below.';
    }
}


// ==========================================
// RENDER VERDICT BADGE
// ==========================================
function renderVerdict(verdict, avgScore) {
    const iconEl = document.getElementById('verdict-icon');
    const titleEl = document.getElementById('verdict-title');
    const descEl = document.getElementById('verdict-description');
    if (!iconEl || !titleEl || !descEl) return;

    // Determine verdict from score if not passed
    let finalVerdict = verdict;
    if (!finalVerdict) {
        if (avgScore >= 8) finalVerdict = 'Strong Candidate';
        else if (avgScore >= 5) finalVerdict = 'Average Performance';
        else finalVerdict = 'Needs Improvement';
    }

    const configs = {
        'Strong Candidate': {
            icon: '<i class="fas fa-trophy"></i>',
            bg: 'rgba(34,197,94,0.15)',
            color: '#4ade80',
            desc: `Outstanding performance! Your answers demonstrated strong technical knowledge, clear communication, and excellent relevance. You are a strong hire candidate.`
        },
        'Average Performance': {
            icon: '<i class="fas fa-chart-line"></i>',
            bg: 'rgba(245,158,11,0.15)',
            color: '#fbbf24',
            desc: `Solid performance overall. Some answers were strong while others need refinement. With targeted preparation you can significantly improve your score.`
        },
        'Needs Improvement': {
            icon: '<i class="fas fa-seedling"></i>',
            bg: 'rgba(239,68,68,0.15)',
            color: '#f87171',
            desc: `Your answers need significant improvement in relevance, correctness, or clarity. Review the per-question feedback below for specific guidance.`
        }
    };

    const cfg = configs[finalVerdict] || configs['Needs Improvement'];

    iconEl.style.background = cfg.bg;
    iconEl.style.color = cfg.color;
    iconEl.innerHTML = cfg.icon;
    titleEl.innerText = finalVerdict;
    titleEl.style.color = cfg.color;
    descEl.innerText = cfg.desc;
}

// ==========================================
// RENDER PER-QUESTION Q&A CARDS
// ==========================================
function renderQACards(qaBreakdown) {
    const container = document.getElementById('qa-cards-container');
    if (!container) return;

    if (!qaBreakdown || qaBreakdown.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:40px; color:var(--text-dim);">
                <i class="fas fa-comment-slash" style="font-size:2rem; margin-bottom:12px; opacity:0.4; display:block;"></i>
                No per-question breakdown available for this session.
            </div>`;
        return;
    }

    container.innerHTML = qaBreakdown.map((item, index) => {
        const score = Number(item.score || 0);
        const feedback = item.feedback || 'No feedback available.';
        const relevance = Number(item.relevance || 0);
        const correctness = Number(item.correctness || 0);
        const clarity = Number(item.clarity || 0);

        // Score tier
        let scoreClass = 'score-low';
        if (score >= 8) scoreClass = 'score-high';
        else if (score >= 5) scoreClass = 'score-mid';

        // Feedback border color
        let feedbackBorder = '#ef4444';
        if (score >= 8) feedbackBorder = '#22c55e';
        else if (score >= 5) feedbackBorder = '#f59e0b';

        // Format question (truncate very long questions at 200 chars for header)
        const questionDisplay = item.question
            ? item.question.trim()
            : 'Question not recorded.';

        // Format answer
        const answerDisplay = item.answer
            ? item.answer.trim()
            : 'No answer recorded.';

        return `
        <div class="qa-card" style="animation: fadeInUp 0.4s ease ${index * 0.08}s both;">
            <div class="qa-card-header">
                <div class="qa-question-wrap">
                    <div class="q-number">Question ${index + 1}</div>
                    <div class="q-text">${escapeHtml(questionDisplay)}</div>
                </div>
                <div class="score-badge ${scoreClass}">
                    <span class="s-num">${score}</span>
                    <span class="s-den">/10</span>
                </div>
            </div>

            <div class="qa-card-body">
                <!-- User Answer -->
                <div class="qa-answer-box">
                    <div class="answer-label"><i class="fas fa-user" style="margin-right:5px;"></i>Your Answer</div>
                    <div class="answer-text">${escapeHtml(answerDisplay)}</div>
                </div>

                <!-- Sub-scores -->
                <div class="sub-scores">
                    <span class="sub-chip">
                        <i class="fas fa-bullseye" style="margin-right:4px; color:var(--accent);"></i>
                        Relevance: ${relevance}/4
                    </span>
                    <span class="sub-chip">
                        <i class="fas fa-check-circle" style="margin-right:4px; color:var(--accent);"></i>
                        Correctness: ${correctness}/3
                    </span>
                    <span class="sub-chip">
                        <i class="fas fa-comments" style="margin-right:4px; color:var(--accent);"></i>
                        Clarity: ${clarity}/3
                    </span>
                </div>

                <!-- AI Feedback -->
                <div class="qa-feedback" style="border-left-color: ${feedbackBorder};">
                    <i class="fas fa-robot"></i>
                    <p>${escapeHtml(feedback)}</p>
                </div>
            </div>
        </div>`;
    }).join('');
}

// ==========================================
// SCORE RING ANIMATION (0 → displayScore out of 10)
// ==========================================
function animateScoreRing(targetScore, ringEl) {
    const scoreEl = ringEl.querySelector('.big-score');
    // Target is /10 — convert to 0-360 degrees
    const targetDeg = (targetScore / 10) * 360;

    let start = null;
    const duration = 1800;

    // Color based on score
    let ringColor = 'var(--accent)';
    if (targetScore < 5) ringColor = '#ef4444';
    else if (targetScore < 8) ringColor = '#f59e0b';

    function step(ts) {
        if (!start) start = ts;
        const prog = Math.min((ts - start) / duration, 1);
        const ease = prog * (2 - prog); // ease-out quad

        const curScore = parseFloat((ease * targetScore).toFixed(1));
        const curDeg = ease * targetDeg;

        if (scoreEl) scoreEl.innerText = curScore.toFixed(1);
        ringEl.style.background = `conic-gradient(${ringColor} ${curDeg}deg, var(--surface2) 0deg)`;

        if (prog < 1) {
            requestAnimationFrame(step);
        } else {
            ringEl.style.boxShadow = `0 0 30px rgba(14,165,233,0.35)`;
        }
    }

    requestAnimationFrame(step);
}

// ==========================================
// METRIC BAR ANIMATIONS
// ==========================================
function animateBar(barId, textId, value) {
    const bar = document.getElementById(barId);
    const txt = document.getElementById(textId);

    if (txt) {
        let cur = 0;
        const target = Math.round(value);
        const step = Math.max(1, Math.floor(target / 40));
        const intvl = setInterval(() => {
            cur = Math.min(cur + step, target);
            txt.innerText = cur + '%';
            if (cur >= target) clearInterval(intvl);
        }, 20);
    }

    if (bar) {
        setTimeout(() => {
            bar.style.width = Math.round(value) + '%';
        }, 200);
    }
}

// ==========================================
// UTILITIES
// ==========================================
/**
 * initGlobalAnalytics — Fetches all past reports and renders a summary
 */
async function initGlobalAnalytics(loadingEl, contentEl) {
    try {
        const { data: { user } } = await window.supabase.auth.getUser();
        if (!user) throw new Error("Please log in to view analytics.");

        // Fetch all reports for this user
        console.log("[History] Fetching ALL sessions for user:", user.id);
        const { data: interviews, error } = await window.supabase
            .from('interview_sessions')
            .select(`
                *,
                interview_reports(technical_score, communication_score, confidence_score)
            `)
            .eq('user_id', user.id)
            .order('started_at', { ascending: false });

        if (error) {
            console.error("[History] Supabase error:", error);
            return;
        }
        console.log(`[History] Successfully fetched ${interviews ? interviews.length : 0} sessions.`);
        interviews?.forEach(i => console.log(`[History] Session ${i.id} status: ${i.status}`));

        if (loadingEl) loadingEl.style.display = 'none';
        const globalSection = document.getElementById('global-analytics-content');
        if (globalSection) globalSection.style.display = 'block';

        const avgEl = document.getElementById('global-avg-score');
        const listEl = document.getElementById('global-scores-list');

        if (!interviews || interviews.length === 0) {
            if (avgEl) avgEl.innerText = '0%';
            // Render List (All past interviews as Cards)
            if (listEl) {
                // Remove the .slice(0, 5) to show EVERYTHING
                listEl.innerHTML = interviews.map(s => {
                    const r = s.interview_reports && s.interview_reports[0];
                    if (!r) return ''; // Skip if report doesn't exist

                    const date = new Date(s.started_at).toLocaleDateString('en-US', {
                        month: 'short', day: 'numeric', year: 'numeric'
                    });

                    // Calculate display score
                    const score = Math.round((Number(r.technical_score || 0) +
                        Number(r.communication_score || 0) +
                        Number(r.confidence_score || 0)) / 3);

                    const role = s.custom_job_title || 'Technical Interview';
                    const company = r.company_name || 'AI Hire';

                    return `
                    <div class="premium-card animate-in" style="display: flex; justify-content: space-between; align-items: center; padding: 20px; margin-bottom: 15px; border-left: 4px solid var(--accent);">
                        <div style="flex: 1;">
                            <div style="font-size: 0.75rem; color: var(--accent); font-weight: 800; letter-spacing: 1px; text-transform: uppercase;">${date}</div>
                            <h3 style="margin: 5px 0; font-size: 1.1rem; color: white;">${role}</h3>
                            <div style="font-size: 0.85rem; color: var(--text-dim);">${company}</div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 20px;">
                            <div style="text-align: center; min-width: 60px;">
                                <div style="font-size: 1.5rem; font-weight: 900; color: white;">${score}%</div>
                                <div style="font-size: 0.6rem; color: var(--text-dim); text-transform: uppercase;">Score</div>
                            </div>
                            <a href="/results?session_id=${s.id}" class="btn-export" style="text-decoration: none; padding: 10px 15px; font-size: 0.8rem; white-space: nowrap;">
                                View Report <i class="fas fa-arrow-right" style="margin-left: 5px;"></i>
                            </a>
                        </div>
                    </div>
                `;
                }).join('');
            }
            return;
        }

        // Calculate Average across all (Tech + Comm + Conf)
        let grandTotal = 0;
        let reportCount = 0;
        interviews.forEach(s => {
            const r = s.interview_reports && s.interview_reports[0];
            if (r) {
                const rowAvg = (Number(r.technical_score || 0) + Number(r.communication_score || 0) + Number(r.confidence_score || 0)) / 3;
                grandTotal += rowAvg;
                reportCount++;
            }
        });
        const finalAvg = reportCount > 0 ? Math.round(grandTotal / reportCount) : 0;
        if (avgEl) avgEl.innerText = finalAvg + '%';

        // Render List (Top 5)
        // Render List (All Sessions as Horizontal Cards)
        if (listEl) {
            // Remove the .slice(0, 5) to show ALL interviews
            listEl.innerHTML = interviews.map(s => {
                const r = s.interview_reports && s.interview_reports[0];
                if (!r) return ''; // Skip sessions without a generated report

                const date = new Date(s.started_at).toLocaleDateString();

                let scoreDisplay = '--';
                const score = Math.round((Number(r.technical_score || 0) +
                    Number(r.communication_score || 0) +
                    Number(r.confidence_score || 0)) / 3);
                scoreDisplay = `${score}%`;

                // --- BRANDING MAPPING & FALLBACKS ---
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

                let company = JOB_ID_MAP[s.job_id] || TITLE_MAP[s.custom_job_title] || 'AI Hire';

                try {
                    const meta = (typeof r.roadmap_items === 'object')
                        ? r.roadmap_items
                        : JSON.parse(r.roadmap_items || '{}');
                    const metaCompany = meta.company_name || meta.company || (meta.original && meta.original.company_name);
                    const metaRole = meta.role_title || meta.role || (meta.original && meta.original.role_title);
                    company = metaCompany || r.company_name || company;
                    if (metaRole) s.custom_job_title = metaRole;
                } catch (e) { }

                let role = s.custom_job_title || 'Technical Interview';

                let displayStatus = s.status || 'completed';
                if (displayStatus === 'in_progress') displayStatus = 'ongoing';

                return `
                    <div class="history-row" data-status="${displayStatus}">
                        <div class="job-meta">
                            <span class="j-role">${role}</span>
                            <span class="j-company">${company}</span>
                        </div>

                        <div class="session-date">
                            ${date}
                        </div>

                        <div class="score-pill">${scoreDisplay}</div>

                        <div class="status-glow ${displayStatus}">
                            <span class="s-dot"></span>${displayStatus === 'ongoing' ? 'IN PROGRESS' : displayStatus.toUpperCase()}
                        </div>

                        <a href="/results?session_id=${s.id}" class="aurora-link-btn">
                            View Report
                        </a>
                    </div>
                `;
            }).join('');
        }

    } catch (err) {
        console.error('[Results] Global Analytics Error:', err);
        showError(loadingEl, err.message);
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showError(loadingEl, message) {
    if (loadingEl) {
        loadingEl.innerHTML = `
            <div class="spinner" style="color:#f87171;"><i class="fas fa-exclamation-circle"></i></div>
            <h3 style="color:#f87171;">Report Unavailable</h3>
            <p>${message}</p>
        `;
    }
}