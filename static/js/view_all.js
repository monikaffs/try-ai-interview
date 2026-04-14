// async function loadFullHistory() {
//     console.log("[History] Initializing history load...");

//     const { data: { user } } = await window.supabase.auth.getUser();

//     if (!user) {
//         console.warn("[History] No authorized user found.");
//         return;
//     }

//     const listContainer = document.getElementById('full-history-list');

//     try {
//         const { data: interviews, error } = await window.supabase
//             .from('interview_sessions')
//             .select(`
//                 *,
//                 interview_reports (
//                     *
//                 )
//             `)
//             .eq('user_id', user.id)
//             .order('started_at', { ascending: false });

//         if (error) throw error;

//         console.log("Fetched interviews:", interviews);

//         if (!Array.isArray(interviews) || interviews.length === 0) {
//             listContainer.innerHTML = `
//                 <div class="empty-history">
//                     <p>No interview sessions found.</p>
//                 </div>`;
//             return;
//         }

//         // --- CALCULATE SUMMARY STATS ---
//         let totalCount = interviews.length;
//         let completedCount = 0;
//         let ongoingCount = 0;
//         let grandTotalScore = 0;
//         let scoredReportsCount = 0;

//         const renderedItems = interviews.map(session => {
//             const reports = session.interview_reports;
//             const report = (reports && reports.length > 0) ? reports[0] : null;

//             // --- BRANDING MAPPING & FALLBACKS ---
//             const JOB_ID_MAP = {
//                 'me-front': 'Meta', 'ms-full': 'Microsoft', 'g-back': 'Google',
//                 's-front': 'Stripe', 'o-ml': 'OpenAI', 'a-back': 'Amazon',
//                 't-ds': 'Tesla', 'ap-ios': 'Apple', 'n-devops': 'Netflix', 'c-sec': 'Cloudflare'
//             };

//             const TITLE_MAP = {
//                 'iOS Developer': 'Apple',
//                 'Frontend Developer': 'Stripe',
//                 'Backend Developer': 'Amazon',
//                 'ML Research Engineer': 'OpenAI',
//                 'Senior Backend Engineer': 'Google',
//                 'Data Scientist': 'Tesla',
//                 'DevOps Engineer': 'Netflix',
//                 'Security Engineer': 'Cloudflare'
//             };

//             let scoreDisplay = '--';

//             // --- REAL DATA STATUS MAPPING ---
//             let displayStatus = session.status || 'in_progress';
//             if (report) displayStatus = 'completed';

//             // Update stats
//             if (displayStatus === 'completed') completedCount++;
//             else ongoingCount++;

//             if (displayStatus === 'in_progress') displayStatus = 'ongoing';

//             // Try ID first, then Title, then Fallback
//             let company = JOB_ID_MAP[session.job_id] || TITLE_MAP[session.custom_job_title] || 'AI Hire';

//             if (report) {
//                 try {
//                     const meta = (typeof report.roadmap_items === 'object') 
//                         ? report.roadmap_items 
//                         : JSON.parse(report.roadmap_items || '{}');

//                     const metaCompany = meta.company_name || meta.company || (meta.original && meta.original.company_name);
//                     const metaRole = meta.role_title || meta.role || (meta.original && meta.original.role_title);

//                     company = metaCompany || report.company_name || company;
//                     if (metaRole) session.custom_job_title = metaRole;

//                 } catch (e) {
//                     console.warn("[History] Branding extraction warning:", e);
//                 }

//                 const score = (
//                     Number(report.technical_score || 0) +
//                     Number(report.communication_score || 0) +
//                     Number(report.confidence_score || 0)
//                 ) / 3;

//                 grandTotalScore += score;
//                 scoredReportsCount++;
//                 scoreDisplay = `${Math.round(score)}%`;
//             }

//             return `
//                 <div class="history-row ${displayStatus}-state" data-status="${displayStatus}">
//                     <div class="job-meta">
//                         <span class="j-role">${session.custom_job_title || 'AI Interview'}</span>
//                         <span class="j-company">${company}</span>
//                     </div>

//                     <div class="session-date">
//                         ${new Date(session.started_at).toLocaleDateString()}
//                     </div>

//                     <div class="score-pill">${scoreDisplay}</div>

//                     <div class="status-glow ${displayStatus}">
//                         <span class="s-dot"></span>${displayStatus === 'ongoing' ? 'IN PROGRESS' : displayStatus.toUpperCase()}
//                     </div>

//                     <a href="/results?session_id=${session.id}" class="aurora-link-btn">
//                         View Report
//                     </a>
//                 </div>
//             `;
//         }).join('');

//         listContainer.innerHTML = renderedItems;

//         // Populate header stats
//         const setStat = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
//         setStat('hist-total', totalCount);
//         setStat('hist-completed', completedCount);
//         setStat('hist-ongoing', ongoingCount);
//         setStat('hist-avg', scoredReportsCount > 0 ? Math.round(grandTotalScore / scoredReportsCount) + '%' : '--');

//     } catch (err) {
//         console.error(err);

//         listContainer.innerHTML =
//             `<p style="color:red;">Failed loading history.</p>`;
//     }
// }

async function loadFullHistory() {
    console.log("[History] Initializing history load...");
    const { data: { user } } = await window.supabase.auth.getUser();
    if (!user) return;

    // Fetch sessions and join with reports to get the score
    const { data: interviews, error } = await window.supabase
        .from('interview_sessions')
        .select(`
            *,
            interview_reports(overall_score, technical_score)
        `)
        .eq('user_id', user.id)
        .order('started_at', { ascending: false });

    if (error) {
        console.error("[History] Error:", error);
        return;
    }

    const listContainer = document.getElementById('full-history-list');
    if (!listContainer) return;

    if (!interviews || interviews.length === 0) {
        listContainer.innerHTML = `<div class="empty-history"><p>No interviews found. Start your first session!</p></div>`;
        return;
    }

    listContainer.innerHTML = interviews.map(i => {
        // Get score from report table or fallback to N/A
        const report = i.interview_reports && i.interview_reports[0];
        const score = report ? (report.overall_score || "N/A") : "N/A";

        const dateStr = new Date(i.started_at).toLocaleDateString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        return `
            <div class="history-row" style="display: flex; justify-content: space-between; align-items: center; padding: 20px; background: var(--surface); border: 1px solid var(--border); border-radius: 15px; margin-bottom: 12px;">
                <div class="job-meta">
                    <span class="j-role" style="display: block; font-weight: 800; color: white; font-size: 1.1rem;">${i.custom_job_title || 'Technical Interview'}</span>
                    <span class="j-company" style="color: var(--text-dim); font-size: 0.85rem;">Completed on ${dateStr}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 30px;">
                    <div class="score-pill" style="background: rgba(14, 165, 233, 0.1); color: var(--accent); padding: 8px 15px; border-radius: 10px; font-weight: 900; font-size: 1.2rem;">
                        ${score}${typeof score === 'number' ? '%' : ''}
                    </div>
                    <a href="/results?session_id=${i.id}" class="aurora-link-btn" style="text-decoration: none; background: var(--accent); color: white; padding: 10px 20px; border-radius: 10px; font-weight: 700; transition: 0.3s;">
                        View Report
                    </a>
                </div>
            </div>
        `;
    }).join('');
}

document.addEventListener('DOMContentLoaded', loadFullHistory);