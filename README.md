# 🎙️ FluentMe — AI-Powered Speech Coaching & Stutter Detection Platform

**FluentMe** is a browser-based AI speech training and coaching platform engineered to make speech therapy, stutter management, and fluency improvement accessible, stigma-free, and engaging through gamified practice and real-time AI speech analytics.

---

## 🌟 Why FluentMe?

Traditional speech therapy tools are often medical, tedious, or expensive. **FluentMe** combines **in-browser digital signal processing (DSP)**, **multi-layer disfluency heuristics**, and **HuggingFace deep learning inference** to give users instant, explainable, actionable speech feedback in a fun, gamified environment.

- 📖 **6 Interactive Practice Modules** — Read Aloud, Word Pronunciation, Tongue Twisters, Answer Questions, Scenario Description, and Number Reading.
- ⚡ **Real-Time Speech Capture & VAD** — Precise Voice Activity Detection (VAD) with sample-rate aligned silence and energy tracking.
- 🧠 **HuggingFace ML Model Verification** — Integrated deep learning backend for ML stutter prediction (`hargunk-fluentme-ml-backend`).
- 📊 **Deterministic 10-Metric Analytics** — Overall Score, Fluency, Pronunciation, Grammar, Pace (WPM), Confidence, Stutter Score, Filler Words, Pauses, and Repetitions.
- 📈 **Dynamic User Progress & Leaderboard** — Supabase authentication, cloud session history, progress charts (Chart.js), XP tracking, and live peer rankings.

---

## 🚀 Key Features & Capabilities

| Feature | Description |
|---|---|
| **Practice Modules** | 6 specialized modules targeting phonetics, rhythm, speed control, and natural conversation. |
| **In-Browser WAV Encoding** | Client-side `wavEncoder.js` converts WebAudio stream to 16kHz 16-bit Mono PCM WAV format for clean ML model input. |
| **Acoustic & Transcript Disfluency Engine** | Detects syllable repeats (*"th-th-this"*), word repeats (*"I... I..."*), prolongations (*"ssss-so"*), filler words (*"um", "uh"*), and acoustic blocks ($\ge 0.8\text{s}$ silent pauses). |
| **HuggingFace Deep Learning Integration** | Connects asynchronously to HuggingFace Gradio 5+ SSE inference to verify stutter probability and model confidence. |
| **Pronunciation & Grammar Scoring** | Word Error Rate (WER), Levenshtein alignment, and sentence completeness scoring against target text. |
| **Gamified Progress Tracking** | XP reward system, streak calculation, skill performance radar charts, and milestone badges. |
| **Supabase Cloud Backend** | User authentication, profile management, and session history persistence. |

---

## 🧠 Speech Processing Architecture

```
                       [ Microphone Stream ]
                                 │
                   ┌─────────────┴─────────────┐
                   ▼                           ▼
        [ WebAudio API / VAD ]        [ MediaRecorder API ]
       (Sample-rate RMS energy)       (Raw PCM Channel Data)
                   │                           │
                   ▼                           ▼
       [ Silence & Block Math ]       [ In-Browser WavEncoder ]
        (Pauses, Hesitations)          (16kHz Mono PCM WAV Blob)
                   │                           │
                   │            ┌──────────────┴──────────────┐
                   │            ▼                             ▼
                   │   [ Web Speech API ]       [ HuggingFace ML Backend ]
                   │    (Transcription)          (predict_stutter model)
                   │            │                             │
                   └────────────┼─────────────────────────────┘
                                ▼
               [ Disfluency & Scoring Engine ]
        (Syllables, Fillers, WER, Pronunciation, Pace)
                                │
                                ▼
         [ 10-Metric Explanatory Score & Feedback ]
                                │
                                ▼
                  [ Supabase Cloud Storage ]
```

---

## 🧮 Scoring System Breakdown

FluentMe produces a deterministic, explainable metrics object for every practice session:

```json
{
  "overall": 85,
  "fluency": 82,
  "pronunciation": 88,
  "grammar": 90,
  "confidence": 78,
  "pace": 84,
  "stutter_score": 12,
  "filler_words": 1,
  "pause_count": 3,
  "repeated_words": 1,
  "feedback": [
    "✨ Great job maintaining smooth speech rhythm!",
    "🎯 Speaking pace is optimal (110-160 WPM target).",
    "📖 Pronunciation accuracy is 92%. Focus on enunciating each syllable."
  ]
}
```

---

## 🧩 Tech Stack

| Layer | Technology |
|---|---|
| **Frontend UI** | HTML5, CSS3, JavaScript (ES6+), Tailwind CSS |
| **Audio Processing** | WebAudio API (ScriptProcessor VAD), MediaRecorder API |
| **Audio Encoding** | Custom In-Browser PCM WAV Encoder (`wavEncoder.js`) |
| **Speech Recognition** | Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) |
| **AI / ML Backend** | HuggingFace Space (`hargunk/fluentme-ml-backend` via Gradio 5+ SSE API) |
| **Database & Auth** | Supabase (Authentication, `profiles` & `sessions` PostgreSQL tables) |
| **Data Visualization** | Chart.js (Line charts, Radar skill breakdowns, Bar charts) |

---

## 🔄 User Journey & Screen Map

| Screen | Page File | Purpose |
|---|---|---|
| **Landing Page** | `index.html` | Overview of FluentMe, features, testimonials, and CTA. |
| **Login / Signup** | `login.html` | Supabase email/password authentication & profile setup. |
| **Dashboard** | `index1.html` | User welcome, active streak, sessions summary, level, recent activity. |
| **Assessment Selection** | `indexfinal.html` / `as.html` | Selection grid for practice modules. |
| **Live Speech Assessment** | `quizfinal.html` / `quizfinal.js` | Microphone recording, live transcript, VAD, disfluency analysis, HuggingFace verification, full 10-metric breakdown. |
| **Profile Stats** | `profile_final.html` | Practice summary, overall XP, skill radar, performance charts. |
| **Progress Page** | `progress.html` | Historical XP growth timeline, milestones, streak history. |
| **Leaderboard** | `leaderboard.html` | Live peer rankings, top 3 showcase, community comparison graphs. |
| **Settings** | `settings.html` | Profile information, preferences, dark mode toggle, logout. |

---

## 💻 Local Development Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/hargun144/fluentme.git
   cd fluentme
   ```

2. **Serve locally**:
   You can serve the directory using Python HTTP server or VS Code Live Server:
   ```bash
   python -m http.server 8000
   ```

3. **Open in Browser**:
   Navigate to `http://localhost:8000` in Google Chrome or Microsoft Edge for optimal SpeechRecognition API support.

---

## 🌐 Live Demo

- **Deployed Application:** [https://fluentme.vercel.app/](https://fluentme.vercel.app/)
- **HuggingFace ML Space:** [hargunk/fluentme-ml-backend](https://huggingface.spaces/hargunk/fluentme-ml-backend)

---

## 👤 Author

**Hargun**  
- GitHub: [@hargun144](https://github.com/hargun144)
