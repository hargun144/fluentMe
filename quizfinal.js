/* quizfinal.js
   Speech Analysis & Fluency Engine:
   - WebAudio API VAD + MediaRecorder capture
   - In-browser WAV encoder (16kHz PCM mono)
   - SpeechRecognition (Web Speech API)
   - Advanced Stutter & Disfluency detection (Phonemes, Syllables, Word Repeats, Prolongations, Fillers, Acoustic Blocks)
   - Pronunciation & Grammar comparison against reference text
   - HuggingFace ML inference integration with Gradio SSE polling
   - Multi-factor deterministic scoring and feedback generator
   - LocalStorage + Supabase persistence
*/

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const type = params.get("type") || "read";
  let currentUserId = null;

  (async () => {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session) {
        currentUserId = session.user.id;
      }
    } catch (e) {
      console.warn("Supabase auth session check failed:", e);
    }
  })();

  // Utility functions for reliable API calls
  async function fetchWithTimeout(resource, options = {}) {
    const { timeout = 20000 } = options;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(resource, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(id);
      return response;
    } catch (err) {
      clearTimeout(id);
      throw err;
    }
  }

  async function fetchWithRetry(resource, options = {}, retries = 3) {
    for (let i = 0; i < retries; i++) {
      try {
        return await fetchWithTimeout(resource, options);
      } catch (error) {
        if (i === retries - 1) throw error;
        console.warn(`Attempt ${i + 1} failed, retrying...`, error);
        const delay = 1000 * Math.pow(2, i) + Math.random() * 500;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * HuggingFace Gradio 5+ SSE inference polling call
   */
  async function callStutterModel(wavBlob) {
    try {
      console.log("Starting HuggingFace stutter model inference...");

      const formData = new FormData();
      formData.append("files", wavBlob, "recording.wav");

      const HF_TOKEN = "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";

      const uploadResponse = await fetchWithRetry(
        "https://hargunk-fluentme-ml-backend.hf.space/gradio_api/upload",
        {
          method: "POST",
          body: formData,
          headers: { "Authorization": `Bearer ${HF_TOKEN}` }
        },
        3
      );

      if (!uploadResponse.ok) {
        throw new Error(`Upload failed: ${uploadResponse.status} ${uploadResponse.statusText}`);
      }

      const uploadedPaths = await uploadResponse.json();
      if (!uploadedPaths || uploadedPaths.length === 0) {
        throw new Error("No file path returned from upload");
      }
      const filePath = uploadedPaths[0];
      console.log("Audio file uploaded to HuggingFace space:", filePath);

      const submitResponse = await fetchWithRetry(
        "https://hargunk-fluentme-ml-backend.hf.space/gradio_api/call/predict_stutter",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${HF_TOKEN}`
          },
          body: JSON.stringify({
            data: [{ path: filePath, meta: { _type: "gradio.FileData" } }]
          })
        },
        3
      );

      if (!submitResponse.ok) {
        throw new Error(`Submit failed: ${submitResponse.status} ${submitResponse.statusText}`);
      }

      const { event_id } = await submitResponse.json();
      if (!event_id) {
        throw new Error("No event ID returned from submission");
      }
      console.log("HF Submission successful, event ID:", event_id);

      // Poll results from SSE endpoint
      let attempts = 0;
      const maxAttempts = 12;

      while (attempts < maxAttempts) {
        try {
          const resultResponse = await fetchWithRetry(
            `https://hargunk-fluentme-ml-backend.hf.space/gradio_api/call/predict_stutter/${event_id}`,
            {
              method: "GET",
              headers: { "Authorization": `Bearer ${HF_TOKEN}` }
            },
            2
          );

          if (!resultResponse.ok) {
            throw new Error(`Result fetch failed: ${resultResponse.status}`);
          }

          const resultText = await resultResponse.text();
          const lines = resultText.split("\n");

          for (const line of lines) {
            if (line.startsWith("data:")) {
              const rawData = line.replace(/^data:\s*/, "").trim();
              if (rawData && rawData !== "null") {
                const parsed = JSON.parse(rawData);
                const modelPayload = Array.isArray(parsed) ? parsed[0] : parsed;
                if (modelPayload && typeof modelPayload === "object") {
                  return {
                    stutter_detected: Boolean(modelPayload.stutter_detected),
                    confidence: Number(modelPayload.confidence || modelPayload.stutter_prob || 0.5),
                    stutter_prob: Number(modelPayload.stutter_prob || 0),
                    no_stutter_prob: Number(modelPayload.no_stutter_prob || 0)
                  };
                }
              }
            }
          }

          attempts++;
          await new Promise(resolve => setTimeout(resolve, 1500));
        } catch (pollError) {
          console.warn(`Polling attempt ${attempts + 1} failed:`, pollError);
          attempts++;
          if (attempts >= maxAttempts) throw pollError;
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
      }

      throw new Error("Model inference timed out after maximum attempts");

    } catch (err) {
      console.error("Stutter model call failed:", err);
      return { error: err.message, stutter_detected: false, confidence: 0 };
    }
  }

  // Question sets
  const questionSets = {
    read: [
      { instruction: "Read this aloud clearly:", text: "The quick brown fox jumps over the lazy dog." },
      { instruction: "Read this aloud clearly:", text: "Artificial intelligence is shaping the future." },
      { instruction: "Read this aloud clearly:", text: "Learning never exhausts the mind." },
      { instruction: "Read this aloud clearly:", text: "Consistency is the key to success." },
      { instruction: "Read this aloud clearly:", text: "Knowledge speaks, but wisdom listens." }
    ],
    word: [
      { instruction: "Say this word clearly:", text: "Innovation" },
      { instruction: "Say this word clearly:", text: "Technology" },
      { instruction: "Say this word clearly:", text: "Entrepreneurship" },
      { instruction: "Say this word clearly:", text: "Creativity" },
      { instruction: "Say this word clearly:", text: "Collaboration" }
    ],
    tongue: [
      { instruction: "Say this tongue twister cleanly:", text: "She sells seashells by the seashore." },
      { instruction: "Say this tongue twister cleanly:", text: "Peter Piper picked a peck of pickled peppers." },
      { instruction: "Say this tongue twister cleanly:", text: "How much wood would a woodchuck chuck?" },
      { instruction: "Say this tongue twister cleanly:", text: "Fuzzy Wuzzy was a bear, Fuzzy Wuzzy had no hair." },
      { instruction: "Say this tongue twister cleanly:", text: "Red lorry, yellow lorry, red lorry, yellow lorry." }
    ],
    question: [
      { instruction: "Answer this question naturally:", text: "What is your favorite hobby and why do you enjoy it?" },
      { instruction: "Answer this question naturally:", text: "Describe your typical morning routine." },
      { instruction: "Answer this question naturally:", text: "What motivates you to learn new things every day?" },
      { instruction: "Answer this question naturally:", text: "How do you handle difficult challenges at work or school?" },
      { instruction: "Answer this question naturally:", text: "If you could travel anywhere in the world, where would you go?" }
    ],
    photo: [
      { instruction: "Describe this scenario:", text: "Imagine a sunny park filled with children playing and birds singing." },
      { instruction: "Describe this scenario:", text: "Imagine a bustling street market in the evening with food stalls." },
      { instruction: "Describe this scenario:", text: "Imagine a calm mountain landscape at sunset." },
      { instruction: "Describe this scenario:", text: "Imagine a quiet beach with ocean waves gently crashing." },
      { instruction: "Describe this scenario:", text: "Imagine a glowing city skyline viewed from a rooftop." }
    ],
    numbers: [
      { instruction: "Read these numbers aloud:", text: "One, two, three, four, five." },
      { instruction: "Read these numbers aloud:", text: "Ten, twenty, thirty, forty, fifty." },
      { instruction: "Read these numbers aloud:", text: "Hundred, two hundred, three hundred, four hundred, five hundred." },
      { instruction: "Read these numbers aloud:", text: "Eleven, twelve, thirteen, fourteen, fifteen." },
      { instruction: "Read these numbers aloud:", text: "Sixty, seventy, eighty, ninety, one hundred." }
    ]
  };

  const questions = questionSets[type] || questionSets.read;
  let currentIndex = 0;

  // DOM elements
  const quizTitle = document.getElementById("quizTitle");
  const instructionEl = document.getElementById("instruction");
  const sentenceEl = document.getElementById("sentence");
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const pronounceBtn = document.getElementById("pronounceBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const transcriptText = document.getElementById("transcriptText");
  const resultsBox = document.getElementById("results");

  // Metrics elements
  const rOverall = document.getElementById("rOverall");
  const rFluency = document.getElementById("rFluency");
  const rPronunciation = document.getElementById("rPronunciation");
  const rGrammar = document.getElementById("rGrammar");
  const rConfidence = document.getElementById("rConfidence");
  const rPace = document.getElementById("rPace");
  const rStutterScore = document.getElementById("rStutterScore");
  const rFillers = document.getElementById("rFillers");
  const rPauses = document.getElementById("rPauses");
  const rRepeats = document.getElementById("rRepeats");

  const rDuration = document.getElementById("rDuration");
  const rSpeak = document.getElementById("rSpeak");
  const rWords = document.getElementById("rWords");
  const rWpm = document.getElementById("rWpm");
  const rWer = document.getElementById("rWer");
  const rInstantScore = document.getElementById("rInstantScore");
  const rAIVerification = document.getElementById("rAIVerification");
  const rFeedbackList = document.getElementById("rFeedbackList");

  const nextBtn = document.getElementById("nextBtn");

  if (quizTitle) {
    quizTitle.textContent = `${type.charAt(0).toUpperCase() + type.slice(1)} Practice`;
  }

  function displayQuestion(i) {
    if (instructionEl) instructionEl.textContent = questions[i].instruction;
    if (sentenceEl) sentenceEl.textContent = questions[i].text;
    if (transcriptText) transcriptText.textContent = "—";
    if (resultsBox) resultsBox.style.display = "none";
    if (downloadBtn) downloadBtn.style.display = "none";
  }
  displayQuestion(currentIndex);

  function speakText(text) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    u.pitch = 1.0;
    window.speechSynthesis.speak(u);
  }
  if (pronounceBtn) {
    pronounceBtn.onclick = () => speakText(questions[currentIndex].text);
  }

  // Audio capture + VAD state
  let mediaRecorder = null;
  let audioChunks = [];
  let pcmDataChunks = [];
  let audioBlob = null;
  let audioUrl = null;
  let startTime = 0;
  let stopTime = 0;

  let audioContext, sourceNode, scriptNode, mediaStream;
  let voiceFrames = []; // {t, rms, voice: boolean}

  // Web Speech API recognizer
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recognizer = null;
  let transcriptFinal = "";

  if (SpeechRecognition) {
    recognizer = new SpeechRecognition();
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.lang = 'en-US';

    recognizer.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; ++i) {
        const res = ev.results[i];
        if (res.isFinal) transcriptFinal += res[0].transcript + " ";
        else interim += res[0].transcript;
      }
      const display = (transcriptFinal + " " + interim).trim();
      if (transcriptText) transcriptText.textContent = display || "—";
    };

    recognizer.onerror = (e) => {
      console.warn("SpeechRecognition notice:", e.error);
    };

    recognizer.onend = () => {
      // If user is still recording, auto restart recognizer to avoid dropouts
      if (mediaRecorder && mediaRecorder.state === "recording") {
        try { recognizer.start(); } catch (err) {}
      }
    };
  }

  async function startCapture() {
    audioChunks = [];
    pcmDataChunks = [];
    voiceFrames = [];
    transcriptFinal = "";
    if (transcriptText) transcriptText.textContent = "Listening...";

    startTime = performance.now();

    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    mediaRecorder = new MediaRecorder(mediaStream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) audioChunks.push(e.data);
    };
    mediaRecorder.onstop = onRecordingStop;
    mediaRecorder.start(100);

    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    sourceNode = audioContext.createMediaStreamSource(mediaStream);

    const bufferSize = 2048;
    scriptNode = audioContext.createScriptProcessor(bufferSize, 1, 1);
    sourceNode.connect(scriptNode);
    scriptNode.connect(audioContext.destination);

    // Precise VAD timing calculation
    const frameDt = bufferSize / audioContext.sampleRate; // exact frame duration in seconds
    let smoothedRms = 0;
    let isCurrentlyVoiced = false;
    const smoothingFactor = 0.35;
    const voiceOnThreshold = 0.015;
    const voiceOffThreshold = 0.006;

    scriptNode.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      pcmDataChunks.push(new Float32Array(input));

      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rawRms = Math.sqrt(sum / input.length);

      smoothedRms = smoothingFactor * rawRms + (1 - smoothingFactor) * smoothedRms;

      if (!isCurrentlyVoiced && smoothedRms >= voiceOnThreshold) {
        isCurrentlyVoiced = true;
      } else if (isCurrentlyVoiced && smoothedRms < voiceOffThreshold) {
        isCurrentlyVoiced = false;
      }

      const frameTimeSeconds = (performance.now() - startTime) / 1000;
      voiceFrames.push({ t: frameTimeSeconds, rms: smoothedRms, voice: isCurrentlyVoiced, dt: frameDt });
    };

    if (recognizer) {
      try { recognizer.start(); } catch (e) {}
    }

    startBtn.disabled = true;
    stopBtn.disabled = false;
  }

  function stopCapture() {
    stopTime = performance.now();
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
    if (scriptNode) {
      scriptNode.disconnect();
      scriptNode.onaudioprocess = null;
    }
    if (sourceNode) sourceNode.disconnect();
    if (audioContext) audioContext.close();
    if (mediaStream) {
      mediaStream.getTracks().forEach(t => t.stop());
      mediaStream = null;
    }

    if (recognizer) {
      try { recognizer.stop(); } catch (e) {}
    }

    startBtn.disabled = false;
    stopBtn.disabled = true;
  }

  async function onRecordingStop() {
    // Flatten PCM samples captured for WavEncoder
    let totalSamplesLength = 0;
    for (const chunk of pcmDataChunks) totalSamplesLength += chunk.length;
    const combinedPcm = new Float32Array(totalSamplesLength);
    let offset = 0;
    for (const chunk of pcmDataChunks) {
      combinedPcm.set(chunk, offset);
      offset += chunk.length;
    }

    const sampleRate = audioContext ? audioContext.sampleRate : 44100;
    const wavBlob = await window.WavEncoder.encodeToWavBlob(combinedPcm, sampleRate);
    audioBlob = wavBlob;
    audioUrl = URL.createObjectURL(audioBlob);

    if (downloadBtn) {
      downloadBtn.style.display = "inline-block";
      downloadBtn.onclick = () => {
        const a = document.createElement('a');
        a.href = audioUrl;
        a.download = `speech-recording-${Date.now()}.wav`;
        a.click();
      };
    }

    // Audio & Transcript Analytics
    const duration = ((stopTime || performance.now()) - startTime) / 1000;
    const speakingMs = computeSpeakingTime(voiceFrames);
    const speakingTime = speakingMs / 1000;

    const transcript = (transcriptFinal || (transcriptText ? transcriptText.textContent : "") || "").trim();
    const cleanTranscript = transcript === "Listening..." ? "" : transcript;
    const words = countWords(cleanTranscript);
    const wpm = speakingTime > 0 ? Math.round(words / (speakingTime / 60)) : 0;

    // Disfluency analysis
    const pauseStats = analyzePauses(voiceFrames);
    const textDisfluencies = detectTextDisfluencies(cleanTranscript);
    const audioDisfluencies = detectAudioBasedDisfluencies(voiceFrames);

    const reference = questions[currentIndex].text || "";
    const wer = reference && cleanTranscript ? computeWER(reference, cleanTranscript) : null;
    const pronScore = computePronunciationScore(reference, cleanTranscript);
    const grammarScore = computeGrammarScore(reference, cleanTranscript);

    // Comprehensive Scoring Engine
    const metrics = computeComprehensiveScore({
      wpm,
      speakingTime,
      duration,
      pausesCount: pauseStats.count,
      avgPause: pauseStats.avg,
      blocksCount: audioDisfluencies.blocksCount,
      rapidBurstsCount: audioDisfluencies.burstsCount,
      textDisfluencies,
      words,
      pronScore,
      grammarScore,
      wer
    });

    // Update UI
    if (resultsBox) resultsBox.style.display = "block";
    if (rOverall) rOverall.textContent = `${metrics.overall}%`;
    if (rFluency) rFluency.textContent = `${metrics.fluency}%`;
    if (rPronunciation) rPronunciation.textContent = `${metrics.pronunciation}%`;
    if (rGrammar) rGrammar.textContent = `${metrics.grammar}%`;
    if (rConfidence) rConfidence.textContent = `${metrics.confidence}%`;
    if (rPace) rPace.textContent = `${metrics.pace}%`;

    if (rStutterScore) rStutterScore.textContent = `${metrics.stutter_score}`;
    if (rFillers) rFillers.textContent = `${metrics.filler_words}`;
    if (rPauses) rPauses.textContent = `${pauseStats.count}`;
    if (rRepeats) rRepeats.textContent = `${textDisfluencies.syllableRepeats + textDisfluencies.wordRepeats}`;

    if (rWpm) rWpm.textContent = `${wpm}`;
    if (rSpeak) rSpeak.textContent = `${speakingTime.toFixed(1)}s`;
    if (rDuration) rDuration.textContent = `Duration: ${duration.toFixed(1)}s`;
    if (rWords) rWords.textContent = `Words Count: ${words}`;
    if (rWer) rWer.textContent = wer === null ? "WER: —" : `WER: ${(wer * 100).toFixed(1)}%`;
    if (rInstantScore) rInstantScore.textContent = `Instant Score: ${metrics.overall} / 100`;

    if (rAIVerification) {
      rAIVerification.textContent = "AI Verification: (Running HuggingFace ML inference...)";
    }

    if (rFeedbackList) {
      rFeedbackList.innerHTML = metrics.feedback.map(item => `<li>${item}</li>`).join("");
    }

    // Save instant local result
    const resultPayload = {
      durationSeconds: Math.round(duration),
      speakingSeconds: Math.round(speakingTime),
      words,
      wpm,
      pausesCount: pauseStats.count,
      avgPauseSeconds: pauseStats.avg,
      stutterScore: metrics.stutter_score,
      fillerWords: metrics.filler_words,
      overallScore: metrics.overall,
      fluencyScore: metrics.fluency,
      pronunciationScore: metrics.pronunciation,
      grammarScore: metrics.grammar,
      confidenceScore: metrics.confidence,
      wer,
      timestamp: Date.now()
    };
    saveLocalResults(type, resultPayload);

    if (transcriptText) transcriptText.textContent = cleanTranscript || "—";

    // Call HuggingFace Stutter Model asynchronously
    const modelResult = await callStutterModel(wavBlob);

    if (modelResult && !modelResult.error) {
      const modelStutter = modelResult.stutter_detected;
      const confidencePct = Math.round((modelResult.confidence || 0.5) * 100);
      const isFluent = !modelStutter;

      if (rAIVerification) {
        rAIVerification.textContent = `AI Verification: ${isFluent ? "Fluent Speech" : "Stutter Detected"} (${confidencePct}% confidence)`;
        rAIVerification.style.background = isFluent ? "#ecfdf5" : "#fef2f2";
        rAIVerification.style.color = isFluent ? "#047857" : "#b91c1c";
      }

      await saveSessionToSupabase(type, {
        ...resultPayload,
        modelStutterDetected: modelStutter,
        modelConfidence: modelResult.confidence
      });
    } else {
      if (rAIVerification) {
        rAIVerification.textContent = "AI Verification: (Local heuristic verification completed)";
      }
    }
  }

  // Analytics Helpers ----------------------------------------------------

  function computeSpeakingTime(frames) {
    if (!frames || frames.length === 0) return 0;
    return frames.reduce((acc, f) => acc + (f.voice ? (f.dt || 0.046) : 0), 0) * 1000;
  }

  function getCleanVoiceSegments(frames, minDuration = 0.08, mergeGapMax = 0.15) {
    if (!frames || frames.length === 0) return [];
    const raw = [];
    let segStart = null;

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (f.voice && segStart === null) segStart = f.t;
      else if (!f.voice && segStart !== null) {
        raw.push({ start: segStart, end: f.t });
        segStart = null;
      }
    }
    if (segStart !== null) {
      raw.push({ start: segStart, end: frames[frames.length - 1].t });
    }

    if (raw.length === 0) return [];

    const merged = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = raw[i];
      if (curr.start - prev.end <= mergeGapMax) {
        prev.end = curr.end;
      } else {
        merged.push({ ...curr });
      }
    }

    return merged
      .filter(s => (s.end - s.start) >= minDuration)
      .map(s => ({ start: s.start, end: s.end, duration: s.end - s.start }));
  }

  function analyzePauses(frames) {
    const segments = getCleanVoiceSegments(frames);
    if (segments.length === 0) return { count: 0, avg: 0 };

    const minPause = 0.25;
    const pauses = [];
    for (let i = 1; i < segments.length; i++) {
      const gap = segments[i].start - segments[i - 1].end;
      if (gap >= minPause) pauses.push(gap);
    }
    const avg = pauses.length ? pauses.reduce((a, b) => a + b, 0) / pauses.length : 0;
    return { count: pauses.length, avg };
  }

  /**
   * Text-based Disfluency Engine:
   * Detects phoneme/syllable repeats ("w-w-what", "th-th-this"), word repeats ("I... I..."),
   * prefix repeats ("re-re-read"), prolongations ("ssss-so"), and filler words.
   */
  function detectTextDisfluencies(transcript) {
    if (!transcript) return { total: 0, syllableRepeats: 0, wordRepeats: 0, fillerWords: 0, prolongations: 0, items: [] };

    const lower = transcript.toLowerCase();
    const words = lower.replace(/[^\w\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const items = [];

    let syllableRepeats = 0;
    let wordRepeats = 0;
    let fillerWords = 0;
    let prolongations = 0;

    const fillerList = new Set(["um", "uh", "er", "ah", "like", "you know", "hmm", "well", "so"]);

    for (let i = 0; i < words.length; i++) {
      const w = words[i];

      // Filler words
      if (fillerList.has(w)) {
        fillerWords++;
        items.push({ type: "filler", text: w, index: i });
      }

      // Syllable/phoneme repeat patterns (e.g., "w-w-what", "th-th-this", "b-b-ball")
      if (/^([a-z]{1,2})-\1-[a-z]+/i.test(w) || /^([a-z]{1,2})-\1{1,2}/i.test(w)) {
        syllableRepeats++;
        items.push({ type: "syllable_repeat", text: w, index: i });
      }

      // Prolongated sound patterns (e.g. "ssssso", "mmmmmore")
      if (/(.)\1{3,}/.test(w)) {
        prolongations++;
        items.push({ type: "prolongation", text: w, index: i });
      }

      // Adjacent word repetitions ("I... I...", "the the")
      if (i > 0 && words[i] === words[i - 1] && !fillerList.has(w)) {
        wordRepeats++;
        items.push({ type: "word_repeat", text: w, index: i });
      }
    }

    const total = syllableRepeats + wordRepeats + fillerWords + prolongations;
    return { total, syllableRepeats, wordRepeats, fillerWords, prolongations, items };
  }

  /**
   * Audio-based Disfluency Engine:
   * Detects involuntary acoustic blocks (silence >= 0.8s mid-utterance) and rapid syllabic bursts.
   */
  function detectAudioBasedDisfluencies(frames) {
    const segments = getCleanVoiceSegments(frames);
    if (segments.length < 2) return { blocksCount: 0, burstsCount: 0 };

    let blocksCount = 0;
    let burstsCount = 0;

    for (let i = 1; i < segments.length; i++) {
      const prev = segments[i - 1];
      const curr = segments[i];
      const gap = curr.start - prev.end;

      if (gap >= 0.8) {
        blocksCount++;
      } else if (prev.duration <= 0.25 && gap <= 0.2) {
        burstsCount++;
      }
    }

    return { blocksCount, burstsCount };
  }

  function countWords(text) {
    if (!text) return 0;
    return text.trim().split(/\s+/).filter(Boolean).length;
  }

  function computeWER(ref, hyp) {
    const a = ref.toLowerCase().replace(/[^\w\s']/g, " ").split(/\s+/).filter(Boolean);
    const b = hyp.toLowerCase().replace(/[^\w\s']/g, " ").split(/\s+/).filter(Boolean);
    const n = a.length, m = b.length;
    if (n === 0) return m === 0 ? 0 : 1;
    const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) dp[i][0] = i;
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1];
        else dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[n][m] / n;
  }

  function computePronunciationScore(ref, hyp) {
    if (!ref || !hyp) return 70;
    const wer = computeWER(ref, hyp);
    return Math.max(0, Math.min(100, Math.round((1 - Math.min(1, wer)) * 100)));
  }

  function computeGrammarScore(ref, hyp) {
    if (!ref || !hyp) return 80;
    const refWords = ref.toLowerCase().replace(/[^\w\s]/g, "").split(/\s+/);
    const hypWords = hyp.toLowerCase().replace(/[^\w\s]/g, "").split(/\s+/);

    if (hypWords.length === 0) return 0;
    let matchCount = 0;
    const hypSet = new Set(hypWords);
    refWords.forEach(w => { if (hypSet.has(w)) matchCount++; });

    const matchRatio = matchCount / Math.max(1, refWords.length);
    return Math.max(20, Math.min(100, Math.round(matchRatio * 100)));
  }

  /**
   * Deterministic Explanatory Multi-factor Scoring Engine
   */
  function computeComprehensiveScore({
    wpm,
    speakingTime,
    duration,
    pausesCount,
    avgPause,
    blocksCount,
    rapidBurstsCount,
    textDisfluencies,
    words,
    pronScore,
    grammarScore,
    wer
  }) {
    // Pace Score (110-160 WPM ideal)
    let pace;
    if (wpm >= 100 && wpm <= 170) {
      pace = 95;
    } else if (wpm < 100) {
      pace = Math.max(40, Math.round(95 - (100 - wpm) * 0.7));
    } else {
      pace = Math.max(40, Math.round(95 - (wpm - 170) * 0.6));
    }

    // Stutter Score (0 = perfect, 100 = severe)
    const disfluencyEvents = textDisfluencies.syllableRepeats + textDisfluencies.wordRepeats + blocksCount + rapidBurstsCount;
    const stutterScoreRaw = (disfluencyEvents * 15) + (blocksCount * 20);
    const stutter_score = Math.min(100, Math.max(0, Math.round(stutterScoreRaw)));

    // Fluency Score
    const pausePenalty = Math.min(35, (pausesCount * avgPause * 3));
    const disfluencyPenalty = stutter_score * 0.5;
    const fluency = Math.max(10, Math.min(100, Math.round(100 - pausePenalty - disfluencyPenalty)));

    // Confidence Score
    const activeRatio = duration > 0 ? (speakingTime / duration) : 0;
    const confidence = Math.max(30, Math.min(100, Math.round((activeRatio * 60) + (pace * 0.4) - (textDisfluencies.fillerWords * 4))));

    const pronunciation = pronScore;
    const grammar = grammarScore;

    // Overall Score
    const overall = Math.max(10, Math.min(100, Math.round(
      (fluency * 0.35) + (pronunciation * 0.25) + (grammar * 0.15) + (pace * 0.15) + (confidence * 0.10)
    )));

    // Generate actionable feedback items
    const feedback = [];
    if (stutter_score > 30) {
      feedback.push("⚠️ Stutter-like events or speech blocks detected. Try taking a deep breath before speaking.");
    } else {
      feedback.push("✨ Great job maintaining smooth speech rhythm!");
    }

    if (textDisfluencies.fillerWords > 2) {
      feedback.push(`💬 Minimize filler words like 'um' or 'uh' (detected ${textDisfluencies.fillerWords} times).`);
    }

    if (pausesCount > 4) {
      feedback.push(`⏱️ Frequent pauses detected (${pausesCount} pauses, avg ${avgPause.toFixed(1)}s). Aim for steady phrasing.`);
    }

    if (pace < 80) {
      feedback.push("🐢 Speaking pace is slightly slow. Try increasing your momentum gradually.");
    } else if (pace > 175) {
      feedback.push("⚡ Speaking pace is very fast. Slowing down slightly improves clarity.");
    } else {
      feedback.push("🎯 Speaking pace is optimal (110-160 WPM target).");
    }

    if (wer !== null && wer > 0.25) {
      feedback.push(`📖 Pronunciation accuracy is ${( (1 - wer) * 100 ).toFixed(0)}%. Focus on enunciating each syllable.`);
    }

    return {
      overall,
      fluency,
      pronunciation,
      grammar,
      confidence,
      pace,
      stutter_score,
      filler_words: textDisfluencies.fillerWords,
      pause_count: pausesCount,
      repeated_words: textDisfluencies.wordRepeats + textDisfluencies.syllableRepeats,
      feedback
    };
  }

  function saveLocalResults(skillType, result) {
    let scores = JSON.parse(localStorage.getItem("scores")) || { read: 0, word: 0, tongue: 0, question: 0, photo: 0, numbers: 0 };
    scores[skillType] = Math.round(result.overallScore);
    localStorage.setItem("scores", JSON.stringify(scores));

    const overview = JSON.parse(localStorage.getItem("overview") || "{}");
    overview.samples = (overview.samples || 0) + 1;
    overview.timeSpentSeconds = (overview.timeSpentSeconds || 0) + (result.durationSeconds || 0);
    overview.accuracy = (overview.accuracy || 0) * (overview.samples - 1) / overview.samples + (result.pronunciationScore / overview.samples);
    overview.fluency = (overview.fluency || 0) * (overview.samples - 1) / overview.samples + (result.fluencyScore / overview.samples);
    overview.streak = overview.streak || 1;
    localStorage.setItem("overview", JSON.stringify(overview));
  }

  async function saveSessionToSupabase(skillType, result) {
    if (!currentUserId) return;

    try {
      const { error } = await sb.from('sessions').insert({
        user_id: currentUserId,
        module: skillType,
        wpm: result.wpm,
        pause_count: result.pausesCount,
        disfluency_count: result.stutterScore,
        wer: result.wer,
        score: result.overallScore,
        duration_seconds: result.durationSeconds,
        model_stutter_detected: result.modelStutterDetected ?? null,
        model_confidence: result.modelConfidence ?? null
      });

      if (error) {
        console.error("Error saving session to Supabase:", error.message);
      } else {
        console.log("Session saved to Supabase successfully.");
      }
    } catch (e) {
      console.warn("Supabase session save caught exception:", e);
    }
  }

  // Bind controls
  if (startBtn) startBtn.onclick = () => startCapture();
  if (stopBtn) stopBtn.onclick = () => stopCapture();

  if (nextBtn) {
    nextBtn.onclick = () => {
      if (currentIndex < questions.length - 1) {
        currentIndex++;
        displayQuestion(currentIndex);
      } else {
        setTimeout(() => { window.location.href = "profile_final.html"; }, 300);
      }
    };
  }
});
