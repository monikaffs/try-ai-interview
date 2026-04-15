import os
import requests
import json
import re
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from functools import wraps
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("SECRET_KEY", "ai_hire_premium_secret_77")

# --- CONFIGURATION ---
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
MODEL_NAME = "meta-llama/llama-3.2-3b-instruct:free"

print("OPENROUTER KEY LOADED:", OPENROUTER_API_KEY)

# Supabase — used server-side to guarantee report saves reach the DB
SUPABASE_URL     = os.getenv("SUPABASE_URL",      "https://isofuilekbgleahrxnkc.supabase.co")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "sb_publishable_M7ZeZgexKOn82r8cXzfxdw_ZRNikdVp")

# Import System Prompt
try:
    from prompts import SYSTEM_PROMPT, GRADER_PROMPT
except ImportError:
    SYSTEM_PROMPT = "You are a senior technical interviewer. Conduct a professional interview."
    GRADER_PROMPT = ""

# --- HELPERS ---

def get_initials(name):
    if not name: return "AI"
    parts = name.split()
    return (parts[0][0] + (parts[1][0] if len(parts) > 1 else parts[0][1])).upper()

def login_required(f):
    """Require an active Flask session. If missing, redirect to /login."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated_function


# --- AUTH & SESSION ROUTES ---

@app.route('/')
def index():
    """Main Landing Page."""
    return render_template('index.html')

@app.route('/api/set_session', methods=['POST'])
def set_session():
    """Bridge: Frontend Supabase Auth -> Flask Session.
    Called after every successful Supabase auth event.
    """
    data = request.get_json(force=True, silent=True) or {}
    user_id = data.get('id')
    email = data.get('email')
    name = data.get('name', 'User') or 'User'

    if user_id and email:
        session.permanent = True
        session['user_id'] = user_id
        session['user_name'] = name
        session['email'] = email
        session['initials'] = get_initials(name)
        return jsonify({"status": "success", "name": name}), 200
    return jsonify({"status": "error", "message": "Missing id or email"}), 400

@app.route('/api/me')
def me():
    """Returns current Flask session info as JSON (for JS to check auth state)."""
    if 'user_id' in session:
        return jsonify({
            "logged_in": True,
            "user_id": session['user_id'],
            "name": session.get('user_name', 'User'),
            "email": session.get('email', '')
        })
    return jsonify({"logged_in": False}), 401

@app.route('/login')
def login():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    return render_template('login.html')

@app.route('/signup')
def signup():
    return render_template('signup.html')

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('index'))

# --- PAGE ROUTES ---
@app.route('/dashboard')
@login_required
def dashboard():
    """Dashboard page — stats/history loaded client-side via Supabase JS."""
    return render_template(
        'dashboard.html',
        name=session.get('user_name', 'User'),
        initials=session.get('initials', 'AI')
    )

@app.route('/auth/callback')
def auth_callback():
    """OAuth redirect landing page — JS reads the token hash and syncs Flask."""
    return render_template('auth_callback.html')

@app.route('/view_all')
@login_required
def view_all():
    return render_template('view_all.html',
        name=session.get('user_name', 'User'),
        initials=session.get('initials', 'AI')
    )

@app.route('/explore')
@login_required
def explore():
    return render_template('explore.html',
        name=session.get('user_name', 'User'),
        initials=session.get('initials', 'AI')
    )

@app.route('/profile')
@login_required
def profile():
    return render_template('profile.html',
        name=session.get('user_name', 'User'),
        initials=session.get('initials', 'AI')
    )

@app.route('/results')
@login_required
def results():
    return render_template('results.html',
        name=session.get('user_name', 'User'),
        initials=session.get('initials', 'AI')
    )

@app.route('/setup')
@login_required
def setup():
    return render_template('setup.html')




# --- AI INTERVIEW CORE ---

@app.route('/interview')
@login_required
def interview():
    session['chat_history'] = []
    return render_template('interview.html')

@app.route('/chat', methods=['POST'])
def chat():
    user_input = request.json.get("message")
    qa_count   = request.json.get("qa_count", 0) # Track how many questions have been asked
    
    if not user_input:
        return jsonify({"error": "No message"}), 400

    if 'chat_history' not in session:
        session['chat_history'] = []

    user_context = {
        "name": session.get("user_name"),
        "role": session.get("current_role", "Candidate"),
        "experience": session.get("experience_level", "Entry-level")
    }

    session['chat_history'].append({"role": "user", "content": user_input})
    
    # --- DYNAMIC TERMINATION INJECTION ---
    # If we've reached 5 questions, force the AI to wrap up.
    termination_inject = ""
    if qa_count >= 5:
        termination_inject = "\n\nCRITICAL: The candidate has answered 5 questions. This is the end. You MUST now end the interview by stating exactly: 'Thank you for your time. This concludes the interview. We will let you know about the next steps. [SESSION_TERMINATED]'"

    full_system_prompt = f"{SYSTEM_PROMPT}\nCandidate: {user_context['name']}\nTarget Role: {user_context['role']}\nLevel: {user_context['experience']}{termination_inject}"
    messages = [{"role": "system", "content": full_system_prompt}] + session['chat_history']

    try:
        response = requests.post(
            url="https://openrouter.ai/api/v1/chat/completions",
            headers={"Authorization": f"Bearer {OPENROUTER_API_KEY}", "Content-Type": "application/json"},
            json={"model": MODEL_NAME, "messages": messages}
        )
        if response.status_code == 200:
            ai_message = response.json()['choices'][0]['message']['content']
            session['chat_history'].append({"role": "assistant", "content": ai_message})
            session.modified = True
            return jsonify({"response": ai_message})
        return jsonify({"error": "AI Engine unavailable"}), 502
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# --- THE REAL EVALUATOR (FINALIZING REPORT) ---

@app.route('/api/generate_report', methods=['POST'])
def generate_report():
    data = request.get_json()
    session_id = data.get('session_id')
    transcript = data.get('transcript')

    if not session_id or not transcript:
        return jsonify({"error": "Missing data"}), 400

    grader_prompt = f"""
    Analyze this interview transcript:
    {transcript}

    Return JSON ONLY:
    {{
      "technical_score": (0-100),
      "communication_score": (0-100),
      "confidence_score": (0-100),
      "overall_score": (0-100),
      "feedback_summary": "Professional summary",
      "roadmap_items": ["3 study topics"]
    }}
    """

    try:
        response = requests.post(
            url="https://openrouter.ai/api/v1/chat/completions",
            headers={"Authorization": f"Bearer {OPENROUTER_API_KEY}", "Content-Type": "application/json"},
            json={"model": MODEL_NAME, "messages": [{"role": "system", "content": grader_prompt}]}
        )
        if response.status_code == 200:
            report_raw = response.json()['choices'][0]['message']['content']
            
            # Use Regex to extract only the JSON object
            match = re.search(r'(\{.*\})', report_raw, re.DOTALL)
            if match:
                report_clean = match.group(1).strip()
            else:
                report_clean = report_raw.replace('```json', '').replace('```', '').strip()
                
            return jsonify({"status": "success", "report": report_clean}), 200
        return jsonify({"error": "AI Grader failed"}), 502
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# --- CALL AI HELPER ---

def call_ai(messages, model=None):
    """Shared helper: calls OpenRouter and returns the AI text response."""
    target_model = model or MODEL_NAME
    response = requests.post(
        url="https://openrouter.ai/api/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {OPENROUTER_API_KEY}",
            "Content-Type": "application/json"
        },
        json={"model": target_model, "messages": messages}
    )
    if response.status_code == 200:
        return response.json()['choices'][0]['message']['content']
    raise Exception(f"OpenRouter error {response.status_code}: {response.text}")


# --- PER-QUESTION EVALUATOR ---

@app.route('/api/evaluate_session', methods=['POST'])
def evaluate_session():
    """
    Evaluates each Q&A pair individually using the structured GRADER_PROMPT rubric.
    Scoring: Relevance(0-4) + Correctness(0-3) + Clarity(0-3) = Total(0-10) per question.
    Saves the full breakdown to interview_reports.
    """
    data = request.get_json()
    session_id = data.get('session_id')
    qa_pairs   = data.get('qa_pairs', [])       # [{question, answer, timestamp}, ...]
    duration   = data.get('duration_seconds', 0)
    tab_switches = data.get('tab_switches', 0)

    if not session_id or not qa_pairs:
        return jsonify({"error": "Missing session_id or qa_pairs"}), 400

    evaluated = []   # Will hold per-question results

    for item in qa_pairs:
        question = item.get('question', '').strip()
        answer   = item.get('answer', '').strip()

        if not question or not answer:
            continue  # Skip empty pairs

        grader_user_msg = f"Question: {question}\n\nCandidate Answer: {answer}"

        try:
            raw = call_ai([
                {"role": "system", "content": GRADER_PROMPT},
                {"role": "user",   "content": grader_user_msg}
            ])

            # Strip markdown fences if AI wrapped in ```json ... ```
            clean = re.sub(r'```(?:json)?', '', raw).replace('```', '').strip()
            # Extract the JSON object
            match = re.search(r'(\{.*\})', clean, re.DOTALL)
            parsed = json.loads(match.group(1)) if match else json.loads(clean)

            relevance   = max(0, min(4, int(parsed.get('relevance',   0))))
            correctness = max(0, min(3, int(parsed.get('correctness', 0))))
            clarity     = max(0, min(3, int(parsed.get('clarity',     0))))
            total       = relevance + correctness + clarity
            feedback    = parsed.get('feedback', 'No feedback generated.')

        except Exception as e:
            # If AI call or JSON parsing fails for this pair, assign 0 with error note
            relevance, correctness, clarity, total = 0, 0, 0, 0
            feedback = f"Evaluation unavailable for this question. ({str(e)[:60]})"

        evaluated.append({
            "question":    question,
            "answer":      answer,
            "timestamp":   item.get('timestamp', ''),
            "relevance":   relevance,
            "correctness": correctness,
            "clarity":     clarity,
            "score":       total,
            "feedback":    feedback
        })

    if not evaluated:
        return jsonify({"error": "No valid Q&A pairs to evaluate"}), 422

    # --- AGGREGATE SCORES ---
    num_q = len(evaluated)

    avg_total       = round(sum(e['score']       for e in evaluated) / num_q, 1)
    avg_correctness = round(sum(e['correctness'] for e in evaluated) / num_q, 1)
    avg_clarity     = round(sum(e['clarity']     for e in evaluated) / num_q, 1)
    avg_relevance   = round(sum(e['relevance']   for e in evaluated) / num_q, 1)

    # Scale 0-10 averages → 0-100 for existing UI bars
    # GLOBAL RULE: No perfect 100. Max realistic score is 95.
    technical_score     = min(95, round((avg_correctness / 3) * 100) - 2)
    communication_score = min(95, round((avg_clarity     / 3) * 100) - 2)
    confidence_score    = min(95, round((avg_relevance   / 4) * 100) - 2)
    
    # Base overall on avg_total (0-10) scaled to 100, then apply deduction
    raw_overall   = (avg_total / 10) * 100
    overall_score = min(95, round(raw_overall - 3)) 

    # Ensure no score drops below 0
    technical_score     = max(0, technical_score)
    communication_score = max(0, communication_score)
    confidence_score    = max(0, confidence_score)
    overall_score       = max(0, overall_score)

    # Verdict
    if avg_total >= 8.5:
        verdict = "Strong Candidate"
    elif avg_total >= 6.0:
        verdict = "Average Performance"
    else:
        verdict = "Needs Improvement"

    # Build feedback summary
    high = [e for e in evaluated if e['score'] >= 8]
    low  = [e for e in evaluated if e['score'] <= 4]
    summary_parts = [f"Candidate completed {num_q} question(s) with an average score of {avg_total}/10. Verdict: {verdict}."]
    if high:
        summary_parts.append(f"Strong performance on {len(high)} question(s).")
    if low:
        summary_parts.append(f"Needs improvement on {len(low)} question(s).")
    feedback_summary = " ".join(summary_parts)

    # Store full Q&A breakdown in the roadmap_items JSON column
    report_payload = {
        "qa_breakdown": evaluated,
        "verdict": verdict,
        "avg_score": avg_total
    }

    # --- UPDATE SESSION STATUS TO COMPLETED (Server-side, before returning) ---
    try:
        update_resp = requests.patch(
            f"{SUPABASE_URL}/rest/v1/interview_sessions?id=eq.{session_id}",
            headers={
                "apikey": SUPABASE_ANON_KEY,
                "Authorization": f"Bearer {SUPABASE_ANON_KEY}",
                "Content-Type": "application/json",
                "Prefer": "return=minimal"
            },
            json={"status": "completed"}
        )
        print(f"[evaluate_session] DB status update: {update_resp.status_code}")
    except Exception as update_err:
        print(f"[evaluate_session] DB status update failed: {update_err}")

    try:
        # Return the evaluated data to the frontend.
        # The frontend (with the user's Supabase JWT) will save it to the DB.
        return jsonify({
            "status": "success",
            "report": {
                "technical_score":     technical_score,
                "communication_score": communication_score,
                "confidence_score":    confidence_score,
                "overall_score":       overall_score,
                "feedback_summary":    feedback_summary,
                "roadmap_items":       json.dumps(report_payload),
                "verdict":             verdict,
                "avg_score":           avg_total,
                "qa_breakdown":        evaluated
            }
        }), 200

    except Exception as e:
        print(f"[evaluate_session] Exception: {e}")
        return jsonify({"error": str(e)}), 500


# --- UTILITIES ---

@app.route('/api/update_context', methods=['POST'])
@login_required
def update_context():
    data = request.get_json()
    session['current_role'] = data.get('role')
    session['experience_level'] = data.get('experience')
    return jsonify({"status": "Context updated"}), 200

@app.route('/clear')
def clear():
    session.clear()
    return "Session cleared."

if __name__ == '__main__':
    app.run(debug=True, port=5000)

