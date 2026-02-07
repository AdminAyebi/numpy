/* ============================================
   Speech to Book - Application Logic
   ============================================ */

(function () {
  "use strict";

  // ---- State ----
  const state = {
    bookTitle: "",
    author: "",
    chapters: [],
    activeChapterId: null,
    isRecording: false,
    recognition: null,
    settings: {
      apiKey: "",
      apiEndpoint: "https://api.openai.com/v1/chat/completions",
      model: "gpt-4o",
      tone: "literary",
      person: "first",
      customInstructions: "",
    },
  };

  // ---- DOM References ----
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const dom = {
    bookTitle: $("#book-title-input"),
    author: $("#author-input"),
    chapterList: $("#chapter-list"),
    addChapterBtn: $("#add-chapter-btn"),
    chapterTitle: $("#chapter-title-input"),
    recordBtn: $("#record-btn"),
    recordLabel: $(".record-label"),
    recordingIndicator: $("#recording-indicator"),
    languageSelect: $("#language-select"),
    transcriptArea: $("#transcript-area"),
    clearTranscriptBtn: $("#clear-transcript-btn"),
    wordCount: $("#word-count"),
    refineBtn: $("#refine-btn"),
    proseArea: $("#prose-area"),
    proseWordCount: $("#prose-word-count"),
    appendBtn: $("#append-to-chapter-btn"),
    replaceBtn: $("#replace-chapter-btn"),
    reRefineBtn: $("#re-refine-btn"),
    chapterPreview: $("#chapter-preview"),
    editChapterBtn: $("#edit-chapter-btn"),
    exportBtn: $("#export-btn"),
    settingsBtn: $("#settings-btn"),
    settingsModal: $("#settings-modal"),
    exportModal: $("#export-modal"),
    loadingOverlay: $("#loading-overlay"),
    apiKeyInput: $("#api-key-input"),
    apiEndpointInput: $("#api-endpoint-input"),
    modelInput: $("#model-input"),
    toneSelect: $("#tone-select"),
    personSelect: $("#person-select"),
    customInstructions: $("#custom-instructions"),
    saveSettingsBtn: $("#save-settings-btn"),
    exportJsonBtn: $("#export-json-btn"),
    importJsonBtn: $("#import-json-btn"),
    importFileInput: $("#import-file-input"),
    clearAllBtn: $("#clear-all-btn"),
  };

  // ---- Persistence ----
  const STORAGE_KEY = "speech-to-book-data";

  function saveState() {
    const data = {
      bookTitle: state.bookTitle,
      author: state.author,
      chapters: state.chapters,
      activeChapterId: state.activeChapterId,
      settings: state.settings,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn("Failed to save state:", e);
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      state.bookTitle = data.bookTitle || "";
      state.author = data.author || "";
      state.chapters = data.chapters || [];
      state.activeChapterId = data.activeChapterId || null;
      if (data.settings) {
        Object.assign(state.settings, data.settings);
      }
    } catch (e) {
      console.warn("Failed to load state:", e);
    }
  }

  // ---- Utility ----
  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function countWords(text) {
    if (!text || !text.trim()) return 0;
    return text.trim().split(/\s+/).length;
  }

  function getTextContent(el) {
    return el.innerText || el.textContent || "";
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // ---- Chapter Management ----
  function createChapter(title) {
    const chapter = {
      id: generateId(),
      title: title || `Chapter ${state.chapters.length + 1}`,
      content: "",
      rawTranscripts: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    state.chapters.push(chapter);
    state.activeChapterId = chapter.id;
    saveState();
    renderChapterList();
    loadActiveChapter();
    return chapter;
  }

  function deleteChapter(id) {
    if (!confirm("Delete this chapter? This cannot be undone.")) return;
    state.chapters = state.chapters.filter((c) => c.id !== id);
    if (state.activeChapterId === id) {
      state.activeChapterId = state.chapters.length
        ? state.chapters[0].id
        : null;
    }
    saveState();
    renderChapterList();
    loadActiveChapter();
  }

  function getActiveChapter() {
    return state.chapters.find((c) => c.id === state.activeChapterId) || null;
  }

  function moveChapter(id, direction) {
    const idx = state.chapters.findIndex((c) => c.id === id);
    if (idx < 0) return;
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= state.chapters.length) return;
    [state.chapters[idx], state.chapters[newIdx]] = [
      state.chapters[newIdx],
      state.chapters[idx],
    ];
    saveState();
    renderChapterList();
  }

  function renderChapterList() {
    dom.chapterList.innerHTML = "";
    state.chapters.forEach((ch, idx) => {
      const li = document.createElement("li");
      li.dataset.id = ch.id;
      if (ch.id === state.activeChapterId) li.classList.add("active");

      const nameSpan = document.createElement("span");
      nameSpan.className = "chapter-name";
      nameSpan.textContent = `${idx + 1}. ${ch.title}`;
      li.appendChild(nameSpan);

      const actions = document.createElement("span");
      actions.className = "chapter-actions";

      const upBtn = document.createElement("button");
      upBtn.textContent = "\u2191";
      upBtn.title = "Move up";
      upBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveChapter(ch.id, -1);
      });

      const downBtn = document.createElement("button");
      downBtn.textContent = "\u2193";
      downBtn.title = "Move down";
      downBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveChapter(ch.id, 1);
      });

      const delBtn = document.createElement("button");
      delBtn.textContent = "\u00d7";
      delBtn.title = "Delete";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteChapter(ch.id);
      });

      actions.appendChild(upBtn);
      actions.appendChild(downBtn);
      actions.appendChild(delBtn);
      li.appendChild(actions);

      li.addEventListener("click", () => {
        saveCurrentChapterEdits();
        state.activeChapterId = ch.id;
        saveState();
        renderChapterList();
        loadActiveChapter();
      });

      dom.chapterList.appendChild(li);
    });
  }

  function loadActiveChapter() {
    const ch = getActiveChapter();
    if (ch) {
      dom.chapterTitle.value = ch.title;
      dom.chapterPreview.textContent = ch.content;
      dom.chapterPreview.removeAttribute("contenteditable");
      dom.editChapterBtn.textContent = "Edit";
    } else {
      dom.chapterTitle.value = "";
      dom.chapterPreview.textContent = "";
    }
    dom.transcriptArea.textContent = "";
    dom.proseArea.textContent = "";
    updateWordCounts();
    updateButtonStates();
  }

  function saveCurrentChapterEdits() {
    const ch = getActiveChapter();
    if (!ch) return;
    ch.title = dom.chapterTitle.value || ch.title;
    if (dom.chapterPreview.getAttribute("contenteditable") === "true") {
      ch.content = getTextContent(dom.chapterPreview);
    }
    ch.updatedAt = new Date().toISOString();
    saveState();
  }

  // ---- Word Counts & Button States ----
  function updateWordCounts() {
    const transcriptText = getTextContent(dom.transcriptArea);
    const proseText = getTextContent(dom.proseArea);
    dom.wordCount.textContent = `${countWords(transcriptText)} words`;
    dom.proseWordCount.textContent = `${countWords(proseText)} words`;
  }

  function updateButtonStates() {
    const hasTranscript = getTextContent(dom.transcriptArea).trim().length > 0;
    const hasProse = getTextContent(dom.proseArea).trim().length > 0;
    const hasChapter = !!getActiveChapter();

    dom.refineBtn.disabled = !hasTranscript;
    dom.reRefineBtn.disabled = !hasProse;
    dom.appendBtn.disabled = !hasProse || !hasChapter;
    dom.replaceBtn.disabled = !hasProse || !hasChapter;
  }

  // ---- Speech Recognition ----
  function initSpeechRecognition() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      dom.recordBtn.disabled = true;
      dom.recordBtn.title = "Speech recognition not supported in this browser";
      console.warn("Speech Recognition API not available");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = dom.languageSelect.value;

    let finalTranscript = "";

    recognition.onstart = () => {
      state.isRecording = true;
      dom.recordBtn.classList.add("recording");
      dom.recordLabel.textContent = "Stop";
      dom.recordingIndicator.classList.add("active");
    };

    recognition.onresult = (event) => {
      let interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript + " ";
        } else {
          interimTranscript += transcript;
        }
      }

      const existing = getTextContent(dom.transcriptArea).replace(
        /\u200b/g,
        ""
      );
      // Only show accumulated final + current interim
      const baseText = existing.endsWith(finalTranscript.trimEnd())
        ? existing
        : (
            existing.slice(
              0,
              existing.length - (state._lastInterim || "").length
            ) + finalTranscript
          ).trim();

      dom.transcriptArea.textContent =
        (baseText ? baseText + " " : "") + interimTranscript;
      state._lastInterim = interimTranscript;

      updateWordCounts();
      updateButtonStates();

      // Auto-scroll transcript
      dom.transcriptArea.scrollTop = dom.transcriptArea.scrollHeight;
    };

    recognition.onend = () => {
      // If still recording flag is on, restart (browser may stop after silence)
      if (state.isRecording) {
        // Save the final transcript accumulated so far
        const current = getTextContent(dom.transcriptArea);
        if (current.trim()) {
          finalTranscript = "";
          state._lastInterim = "";
        }
        try {
          recognition.start();
        } catch (e) {
          stopRecording();
        }
        return;
      }
      finalTranscript = "";
      state._lastInterim = "";
      dom.recordBtn.classList.remove("recording");
      dom.recordLabel.textContent = "Record";
      dom.recordingIndicator.classList.remove("active");
    };

    recognition.onerror = (event) => {
      console.warn("Speech recognition error:", event.error);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        alert(
          "Microphone access denied. Please allow microphone access and try again."
        );
        stopRecording();
      }
    };

    state.recognition = recognition;
  }

  function startRecording() {
    if (!state.recognition) {
      alert(
        "Speech recognition is not available in your browser. Try Chrome or Edge."
      );
      return;
    }
    state.recognition.lang = dom.languageSelect.value;
    state.isRecording = true;
    state._lastInterim = "";
    try {
      state.recognition.start();
    } catch (e) {
      console.warn("Recognition start error:", e);
    }
  }

  function stopRecording() {
    state.isRecording = false;
    if (state.recognition) {
      try {
        state.recognition.stop();
      } catch (e) {
        // Already stopped
      }
    }
    dom.recordBtn.classList.remove("recording");
    dom.recordLabel.textContent = "Record";
    dom.recordingIndicator.classList.remove("active");
  }

  // ---- AI Prose Refinement ----
  function buildSystemPrompt() {
    const s = state.settings;
    const toneDescriptions = {
      literary:
        "Write in a rich literary style with vivid imagery, careful word choice, and elegant sentence structures.",
      conversational:
        "Write in a warm, accessible conversational tone suitable for non-fiction, as if speaking directly to the reader.",
      memoir:
        "Write in an intimate, reflective memoir style that balances personal experience with universal insight.",
      academic:
        "Write in a clear, precise academic style with well-structured arguments and measured language.",
      journalistic:
        "Write in a crisp, engaging journalistic style that hooks the reader and conveys information efficiently.",
      thriller:
        "Write in a taut, propulsive style with short sentences, sharp dialogue, and relentless pacing.",
    };

    const personDescriptions = {
      first: "first person (I/we)",
      "third-limited": "third person limited point of view",
      "third-omniscient": "third person omniscient point of view",
      second: "second person (you)",
    };

    let prompt = `You are a world-class book editor and ghostwriter. Your task is to transform raw spoken transcripts into polished, book-ready prose.

CORE RULES:
1. PRESERVE the speaker's authentic voice, ideas, meaning, and intent. Never add information that was not present.
2. REMOVE all filler words (um, uh, like, you know, basically, literally, sort of, kind of, I mean, right, so yeah, etc.).
3. REMOVE false starts, repetitions, and self-corrections. Keep only the intended final version.
4. FIX grammar, punctuation, and sentence structure while maintaining natural flow.
5. IMPROVE clarity by restructuring sentences that are convoluted, but preserve the original meaning precisely.
6. ORGANIZE thoughts into coherent paragraphs with smooth transitions.
7. MAINTAIN continuity - this is part of an ongoing book. The prose should flow naturally as a continuation.
8. DO NOT add chapter titles, headers, or meta-commentary. Output only the refined prose.
9. DO NOT add introductory phrases like "Here is the refined version" - output only the prose itself.

STYLE: ${toneDescriptions[s.tone] || toneDescriptions.literary}

NARRATIVE PERSON: Write in ${personDescriptions[s.person] || personDescriptions.first}.`;

    if (s.customInstructions && s.customInstructions.trim()) {
      prompt += `\n\nADDITIONAL AUTHOR INSTRUCTIONS:\n${s.customInstructions.trim()}`;
    }

    return prompt;
  }

  function buildUserPrompt(rawText, chapterContext) {
    let prompt = "";
    if (chapterContext && chapterContext.trim()) {
      prompt += `EXISTING CHAPTER CONTENT (for context and continuity - do NOT repeat this):\n---\n${chapterContext.slice(-2000)}\n---\n\n`;
    }
    prompt += `RAW TRANSCRIPT TO REFINE:\n---\n${rawText}\n---\n\nTransform this transcript into polished, book-ready prose. Output only the refined text.`;
    return prompt;
  }

  async function refineWithAI(rawText) {
    const s = state.settings;
    if (!s.apiKey) {
      alert(
        "Please add your API key in Settings to enable AI prose refinement."
      );
      return null;
    }

    const chapter = getActiveChapter();
    const chapterContext = chapter ? chapter.content : "";

    const systemPrompt = buildSystemPrompt();
    const userPrompt = buildUserPrompt(rawText, chapterContext);

    try {
      const response = await fetch(s.apiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${s.apiKey}`,
        },
        body: JSON.stringify({
          model: s.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.6,
          max_tokens: 4096,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(
          `API request failed (${response.status}): ${errBody.slice(0, 200)}`
        );
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("No content in API response");
      }
      return content.trim();
    } catch (err) {
      console.error("Refinement error:", err);
      alert(`Refinement failed: ${err.message}`);
      return null;
    }
  }

  // ---- Fallback: Local Refinement (no API key) ----
  function refineLocally(rawText) {
    let text = rawText;

    // Remove common filler words
    const fillers = [
      "\\bum\\b",
      "\\buh\\b",
      "\\blike\\b(?=\\s*,|\\s+(?:you|it|that|the|a|an|we|he|she|they|I))",
      "\\byou know\\b",
      "\\bbasically\\b",
      "\\bliterally\\b",
      "\\bsort of\\b",
      "\\bkind of\\b",
      "\\bI mean\\b",
      "\\bright\\b(?=\\s*[,?])",
      "\\bso yeah\\b",
      "\\banyway(?:s)?\\b(?=\\s*[,.])",
      "\\bactually\\b(?=\\s*,)",
      "\\bobviously\\b",
    ];

    fillers.forEach((filler) => {
      text = text.replace(new RegExp(filler, "gi"), "");
    });

    // Clean up multiple spaces
    text = text.replace(/\s{2,}/g, " ");

    // Clean up orphaned commas
    text = text.replace(/\s*,\s*,/g, ",");
    text = text.replace(/,\s*\./g, ".");

    // Capitalize first letter of sentences
    text = text.replace(/(^|[.!?]\s+)([a-z])/g, (_, pre, ch) => pre + ch.toUpperCase());

    // Break into sentences and form paragraphs (roughly every 3-5 sentences)
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const paragraphs = [];
    let currentParagraph = [];

    sentences.forEach((sentence, i) => {
      currentParagraph.push(sentence.trim());
      if (
        currentParagraph.length >= 4 ||
        i === sentences.length - 1
      ) {
        paragraphs.push(currentParagraph.join(" "));
        currentParagraph = [];
      }
    });

    return paragraphs.join("\n\n");
  }

  // ---- Event Handlers ----
  function init() {
    loadState();
    initSpeechRecognition();

    // Populate UI from state
    dom.bookTitle.value = state.bookTitle;
    dom.author.value = state.author;

    // Populate settings
    dom.apiKeyInput.value = state.settings.apiKey;
    dom.apiEndpointInput.value = state.settings.apiEndpoint;
    dom.modelInput.value = state.settings.model;
    dom.toneSelect.value = state.settings.tone;
    dom.personSelect.value = state.settings.person;
    dom.customInstructions.value = state.settings.customInstructions;

    // Create a default chapter if none exist
    if (state.chapters.length === 0) {
      createChapter("Chapter 1");
    } else {
      renderChapterList();
      loadActiveChapter();
    }

    // --- Book meta ---
    dom.bookTitle.addEventListener("input", () => {
      state.bookTitle = dom.bookTitle.value;
      saveState();
    });

    dom.author.addEventListener("input", () => {
      state.author = dom.author.value;
      saveState();
    });

    // --- Chapter title ---
    dom.chapterTitle.addEventListener("input", () => {
      const ch = getActiveChapter();
      if (ch) {
        ch.title = dom.chapterTitle.value;
        ch.updatedAt = new Date().toISOString();
        saveState();
        renderChapterList();
      }
    });

    // --- Add chapter ---
    dom.addChapterBtn.addEventListener("click", () => {
      saveCurrentChapterEdits();
      createChapter();
    });

    // --- Record button ---
    dom.recordBtn.addEventListener("click", () => {
      if (state.isRecording) {
        stopRecording();
      } else {
        startRecording();
      }
    });

    // --- Transcript changes ---
    dom.transcriptArea.addEventListener("input", () => {
      updateWordCounts();
      updateButtonStates();
    });

    // --- Clear transcript ---
    dom.clearTranscriptBtn.addEventListener("click", () => {
      dom.transcriptArea.textContent = "";
      updateWordCounts();
      updateButtonStates();
    });

    // --- Refine ---
    dom.refineBtn.addEventListener("click", async () => {
      const rawText = getTextContent(dom.transcriptArea).trim();
      if (!rawText) return;

      if (state.settings.apiKey) {
        dom.loadingOverlay.classList.remove("hidden");
        const refined = await refineWithAI(rawText);
        dom.loadingOverlay.classList.add("hidden");
        if (refined) {
          dom.proseArea.textContent = refined;
        }
      } else {
        // Fallback local refinement
        const refined = refineLocally(rawText);
        dom.proseArea.textContent = refined;
      }

      // Save raw transcript to chapter history
      const ch = getActiveChapter();
      if (ch) {
        ch.rawTranscripts.push({
          text: rawText,
          timestamp: new Date().toISOString(),
        });
        saveState();
      }

      updateWordCounts();
      updateButtonStates();
    });

    // --- Re-refine ---
    dom.reRefineBtn.addEventListener("click", async () => {
      const proseText = getTextContent(dom.proseArea).trim();
      if (!proseText) return;

      if (state.settings.apiKey) {
        dom.loadingOverlay.classList.remove("hidden");
        const refined = await refineWithAI(proseText);
        dom.loadingOverlay.classList.add("hidden");
        if (refined) {
          dom.proseArea.textContent = refined;
        }
      } else {
        const refined = refineLocally(proseText);
        dom.proseArea.textContent = refined;
      }
      updateWordCounts();
      updateButtonStates();
    });

    // --- Prose area changes ---
    dom.proseArea.addEventListener("input", () => {
      updateWordCounts();
      updateButtonStates();
    });

    // --- Append to chapter ---
    dom.appendBtn.addEventListener("click", () => {
      const ch = getActiveChapter();
      if (!ch) return;
      const prose = getTextContent(dom.proseArea).trim();
      if (!prose) return;

      ch.content = ch.content
        ? ch.content.trimEnd() + "\n\n" + prose
        : prose;
      ch.updatedAt = new Date().toISOString();
      saveState();

      dom.chapterPreview.textContent = ch.content;
      dom.chapterPreview.scrollTop = dom.chapterPreview.scrollHeight;

      // Clear working areas for next recording
      dom.transcriptArea.textContent = "";
      dom.proseArea.textContent = "";
      updateWordCounts();
      updateButtonStates();
    });

    // --- Replace chapter ---
    dom.replaceBtn.addEventListener("click", () => {
      const ch = getActiveChapter();
      if (!ch) return;
      const prose = getTextContent(dom.proseArea).trim();
      if (!prose) return;

      if (
        ch.content.trim() &&
        !confirm(
          "Replace all existing chapter content with the refined prose?"
        )
      ) {
        return;
      }

      ch.content = prose;
      ch.updatedAt = new Date().toISOString();
      saveState();

      dom.chapterPreview.textContent = ch.content;

      dom.transcriptArea.textContent = "";
      dom.proseArea.textContent = "";
      updateWordCounts();
      updateButtonStates();
    });

    // --- Edit chapter preview ---
    dom.editChapterBtn.addEventListener("click", () => {
      const isEditing =
        dom.chapterPreview.getAttribute("contenteditable") === "true";
      if (isEditing) {
        // Save edits
        const ch = getActiveChapter();
        if (ch) {
          ch.content = getTextContent(dom.chapterPreview);
          ch.updatedAt = new Date().toISOString();
          saveState();
        }
        dom.chapterPreview.removeAttribute("contenteditable");
        dom.editChapterBtn.textContent = "Edit";
      } else {
        dom.chapterPreview.setAttribute("contenteditable", "true");
        dom.chapterPreview.focus();
        dom.editChapterBtn.textContent = "Save";
      }
    });

    // --- Settings Modal ---
    dom.settingsBtn.addEventListener("click", () => {
      dom.settingsModal.classList.remove("hidden");
    });

    dom.saveSettingsBtn.addEventListener("click", () => {
      state.settings.apiKey = dom.apiKeyInput.value.trim();
      state.settings.apiEndpoint =
        dom.apiEndpointInput.value.trim() ||
        "https://api.openai.com/v1/chat/completions";
      state.settings.model = dom.modelInput.value.trim() || "gpt-4o";
      state.settings.tone = dom.toneSelect.value;
      state.settings.person = dom.personSelect.value;
      state.settings.customInstructions = dom.customInstructions.value;
      saveState();
      dom.settingsModal.classList.add("hidden");
    });

    // --- Export Modal ---
    dom.exportBtn.addEventListener("click", () => {
      saveCurrentChapterEdits();
      dom.exportModal.classList.remove("hidden");
    });

    // --- Export Formats ---
    $$(".export-format-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const format = btn.dataset.format;
        exportBook(format);
        dom.exportModal.classList.add("hidden");
      });
    });

    // --- Export/Import JSON ---
    dom.exportJsonBtn.addEventListener("click", () => {
      saveCurrentChapterEdits();
      const data = {
        bookTitle: state.bookTitle,
        author: state.author,
        chapters: state.chapters,
        settings: { ...state.settings, apiKey: "" },
        exportedAt: new Date().toISOString(),
      };
      downloadFile(
        `${state.bookTitle || "book"}-backup.json`,
        JSON.stringify(data, null, 2),
        "application/json"
      );
    });

    dom.importJsonBtn.addEventListener("click", () => {
      dom.importFileInput.click();
    });

    dom.importFileInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (
            !confirm(
              "Import this book data? This will replace your current book."
            )
          ) {
            return;
          }
          state.bookTitle = data.bookTitle || "";
          state.author = data.author || "";
          state.chapters = data.chapters || [];
          state.activeChapterId =
            state.chapters.length > 0 ? state.chapters[0].id : null;
          if (data.settings) {
            Object.assign(state.settings, data.settings);
          }
          saveState();
          dom.bookTitle.value = state.bookTitle;
          dom.author.value = state.author;
          dom.apiKeyInput.value = state.settings.apiKey;
          dom.apiEndpointInput.value = state.settings.apiEndpoint;
          dom.modelInput.value = state.settings.model;
          dom.toneSelect.value = state.settings.tone;
          dom.personSelect.value = state.settings.person;
          dom.customInstructions.value = state.settings.customInstructions;
          renderChapterList();
          loadActiveChapter();
          dom.settingsModal.classList.add("hidden");
        } catch (err) {
          alert("Invalid JSON file: " + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    // --- Clear All ---
    dom.clearAllBtn.addEventListener("click", () => {
      if (
        !confirm(
          "Delete ALL book data? This cannot be undone. Consider exporting first."
        )
      ) {
        return;
      }
      localStorage.removeItem(STORAGE_KEY);
      state.bookTitle = "";
      state.author = "";
      state.chapters = [];
      state.activeChapterId = null;
      dom.bookTitle.value = "";
      dom.author.value = "";
      createChapter("Chapter 1");
      dom.settingsModal.classList.add("hidden");
    });

    // --- Close modals ---
    $$(".modal-overlay, .modal-close").forEach((el) => {
      el.addEventListener("click", () => {
        $$(".modal").forEach((m) => m.classList.add("hidden"));
      });
    });

    // Close modal on Escape
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        $$(".modal").forEach((m) => m.classList.add("hidden"));
      }
    });

    // --- Keyboard shortcut: Ctrl/Cmd + Enter to refine ---
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (!dom.refineBtn.disabled) {
          dom.refineBtn.click();
        }
      }
    });

    // Auto-save on visibility change
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        saveCurrentChapterEdits();
      }
    });

    // Auto-save periodically
    setInterval(() => {
      saveCurrentChapterEdits();
    }, 30000);
  }

  // ---- Book Export ----
  function exportBook(format) {
    const title = state.bookTitle || "Untitled Book";
    const author = state.author || "Unknown Author";
    let content = "";
    let filename = "";
    let mimeType = "";

    switch (format) {
      case "markdown":
        content = generateMarkdown(title, author);
        filename = `${sanitizeFilename(title)}.md`;
        mimeType = "text/markdown";
        break;
      case "text":
        content = generatePlainText(title, author);
        filename = `${sanitizeFilename(title)}.txt`;
        mimeType = "text/plain";
        break;
      case "html":
        content = generateHtmlBook(title, author);
        filename = `${sanitizeFilename(title)}.html`;
        mimeType = "text/html";
        break;
    }

    downloadFile(filename, content, mimeType);
  }

  function generateMarkdown(title, author) {
    let md = `# ${title}\n\n*By ${author}*\n\n---\n\n`;
    state.chapters.forEach((ch, idx) => {
      md += `## ${ch.title}\n\n`;
      md += ch.content || "*No content yet.*";
      md += "\n\n";
      if (idx < state.chapters.length - 1) md += "---\n\n";
    });
    return md;
  }

  function generatePlainText(title, author) {
    let text = `${title.toUpperCase()}\nBy ${author}\n\n`;
    text += "=".repeat(50) + "\n\n";
    state.chapters.forEach((ch, idx) => {
      text += `${ch.title.toUpperCase()}\n`;
      text += "-".repeat(ch.title.length) + "\n\n";
      text += ch.content || "(No content yet.)";
      text += "\n\n";
      if (idx < state.chapters.length - 1)
        text += "=".repeat(50) + "\n\n";
    });
    return text;
  }

  function generateHtmlBook(title, author) {
    let chaptersHtml = "";
    state.chapters.forEach((ch) => {
      const paragraphs = (ch.content || "")
        .split(/\n\n+/)
        .filter((p) => p.trim())
        .map((p) => `<p>${escapeHtml(p.trim())}</p>`)
        .join("\n      ");
      chaptersHtml += `
    <div class="chapter">
      <h2>${escapeHtml(ch.title)}</h2>
      ${paragraphs || "<p><em>No content yet.</em></p>"}
    </div>`;
    });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      max-width: 680px;
      margin: 60px auto;
      font-family: Georgia, 'Times New Roman', serif;
      color: #2c2c2c;
      line-height: 1.85;
      padding: 0 24px;
      background: #faf9f7;
    }
    .title-page {
      text-align: center;
      padding: 120px 0 80px;
      border-bottom: 1px solid #ddd;
      margin-bottom: 60px;
    }
    .title-page h1 {
      font-size: 2.5rem;
      margin-bottom: 16px;
      letter-spacing: -0.02em;
    }
    .title-page .author {
      font-size: 1.1rem;
      color: #666;
      font-style: italic;
    }
    .chapter {
      margin-bottom: 60px;
      page-break-before: always;
    }
    .chapter h2 {
      font-size: 1.6rem;
      margin-bottom: 24px;
      letter-spacing: -0.01em;
      border-bottom: 1px solid #eee;
      padding-bottom: 12px;
    }
    .chapter p {
      margin-bottom: 16px;
      text-align: justify;
      text-indent: 2em;
    }
    .chapter p:first-of-type {
      text-indent: 0;
    }
    @media print {
      body { margin: 0; padding: 40px; background: white; }
      .chapter { page-break-before: always; }
    }
  </style>
</head>
<body>
  <div class="title-page">
    <h1>${escapeHtml(title)}</h1>
    <p class="author">By ${escapeHtml(author)}</p>
  </div>
  ${chaptersHtml}
</body>
</html>`;
  }

  function sanitizeFilename(name) {
    return name
      .replace(/[^a-zA-Z0-9\s-_]/g, "")
      .replace(/\s+/g, "-")
      .toLowerCase()
      .slice(0, 60);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---- Initialize ----
  document.addEventListener("DOMContentLoaded", init);
})();
