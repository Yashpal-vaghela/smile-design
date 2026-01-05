
(async function () {
  const video = document.getElementById("video");
  const freezeImg = document.getElementById("freezeImg");
  const canvas = document.getElementById("canvas");
  const captureBtn = document.getElementById("captureBtn");
  const recaptureBtn = document.getElementById("recaptureBtn");
  const confirmBtn = document.getElementById("confirmBtn");
  const status = document.getElementById("status");
  const msg = document.getElementById("msg");

  const resultWrap = document.getElementById("resultWrap");
  const resultStatus = document.getElementById("resultStatus");
  const beforeImg = document.getElementById("beforeImg");
  const afterImg = document.getElementById("afterImg");
  const dlBefore = document.getElementById("dlBefore");
  const dlAfter = document.getElementById("dlAfter");
  const errorBox = document.getElementById("errorBox");

  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  let stream = null;
  let running = false;        // detection loop running
  let capturedDataUrl = null; // captured full frame

  function showError(text) {
    if (!text) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
      return;
    }
    errorBox.classList.remove("hidden");
    errorBox.textContent = text;
  }

  function setMessage(text, kind) {
    msg.textContent = text || "";
    msg.className = "muted";
    if (kind === "ok") msg.className = "ok";
    if (kind === "error") msg.className = "error";
  }

  function resetResult() {
    resultWrap.classList.add("hidden");
    resultStatus.textContent = "";
    beforeImg.src = "";
    afterImg.src = "";
    dlBefore.href = "#";
    dlAfter.href = "#";
  }

  async function startCamera() {
    // Always stop existing first
    stopCamera();

    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480 },
      audio: false,
    });

    video.srcObject = stream;
    video.classList.remove("hidden");
    freezeImg.classList.add("hidden");
    freezeImg.src = "";

    await video.play();
  }

  function stopCamera() {
    try {
      if (video && video.srcObject) {
        const s = video.srcObject;
        s.getTracks().forEach((t) => t.stop());
      }
    } catch (e) {}
    video.srcObject = null;
    stream = null;
  }

  async function detectOnce(frameDataUrl) {
    const resp = await fetch("/teeth/api/detect/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: frameDataUrl }),
    });
    return await resp.json();
  }

  async function saveCapture(frameDataUrl) {
    const resp = await fetch("/teeth/api/capture/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: frameDataUrl }),
    });
    return await resp.json();
  }

  async function callGemini(frameDataUrl) {
    // Your current backend uses detector/gemini.py (in this zip) behind /teeth/api/smile-design/
    // If you moved it to a different endpoint, change this URL accordingly.
    const resp = await fetch("/teeth/api/smile-design/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: frameDataUrl }),
    });
    const json = await resp.json();
    return { status: resp.status, json };
  }

  function setControlsForLive() {
    captureBtn.disabled = true;     // enabled by detection threshold
    confirmBtn.disabled = true;     // only after capture
    recaptureBtn.classList.add("hidden");
  }

  function setControlsForCaptured() {
    captureBtn.disabled = true;
    confirmBtn.disabled = !capturedDataUrl;
    recaptureBtn.classList.remove("hidden");
  }

  async function detectLoop() {
    running = true;
    while (running) {
      try {
        // If video is not playing, skip
        if (!video.srcObject || video.readyState < 2) {
          await new Promise((r) => setTimeout(r, 120));
          continue;
        }

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = canvas.toDataURL("image/jpeg", 0.8);

        const data = await detectOnce(frame);

        const conf = typeof data.confidence === "number" ? data.confidence : (data.conf || 0);
        const visible = !!(data.visible || data.smile_visible || data.is_smile_visible);

        status.textContent = `Confidence: ${conf.toFixed(2)} — Visible: ${visible}`;

        // Enable capture only if threshold satisfied (THRESHOLD injected from template)
        const threshold = (typeof THRESHOLD === "number") ? THRESHOLD : 0.65;
        captureBtn.disabled = !(visible && conf >= threshold);

      } catch (e) {
        console.error("detectLoop error:", e);
      }

      // Small delay to avoid spamming server
      await new Promise((r) => setTimeout(r, 180));
    }
  }

  // CAPTURE: stop live camera and show captured image in same place
  captureBtn.addEventListener("click", async () => {
    showError("");
    resetResult();
    setMessage("");

    // freeze current frame
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    capturedDataUrl = canvas.toDataURL("image/jpeg", 0.92);

    // show captured image where video was
    freezeImg.src = capturedDataUrl;
    freezeImg.classList.remove("hidden");
    video.classList.add("hidden");

    // stop detection + camera
    running = false;
    stopCamera();

    // optional server save
    try {
      const saved = await saveCapture(capturedDataUrl);
      if (saved && saved.saved) {
        setMessage(`Captured ✅ (confidence ${(saved.conf || 0).toFixed(2)})`, "ok");
      } else {
        setMessage("Captured ✅", "ok");
      }
    } catch (e) {
      setMessage("Captured ✅", "ok");
    }

    setControlsForCaptured();
  });

  // RECAPTURE: restart live camera + detection
  recaptureBtn.addEventListener("click", async () => {
    showError("");
    resetResult();
    setMessage("");

    capturedDataUrl = null;

    try {
      await startCamera();
      setMessage("Camera restarted. Smile to enable Capture.", "muted");
      setControlsForLive();
      detectLoop(); // restart background detection loop
    } catch (e) {
      console.error(e);
      setMessage("Camera access failed: " + e.message, "error");
      showError("Allow camera access in browser, then refresh.");
    }
  });

  // CONFIRM & GENERATE: ONLY here request goes to Gemini
  confirmBtn.addEventListener("click", async () => {
    showError("");
    resetResult();

    if (!capturedDataUrl) {
      setMessage("Please capture an image first.", "error");
      return;
    }

    confirmBtn.disabled = true;
    setMessage("Generating with Gemini…", "muted");

    try {
      const { status: httpStatus, json } = await callGemini(capturedDataUrl);

      if (httpStatus >= 200 && httpStatus < 300) {
        const beforeUrl = json.before_url || json.before || "";
        const afterUrl = json.after_url || json.after || "";
        resultWrap.classList.remove("hidden");
        resultStatus.textContent = "Result ready ✅";
        beforeImg.src = beforeUrl || capturedDataUrl;
        afterImg.src = afterUrl || beforeUrl || capturedDataUrl;
        dlBefore.href = beforeUrl || capturedDataUrl;
        dlAfter.href = afterUrl || beforeUrl || capturedDataUrl;
        setMessage("Done ✅", "ok");
        return;
      }

      // Not configured / error
      if (httpStatus === 501) {
        setMessage("Gemini is not configured on the server.", "error");
        showError(
          "Fix: set GEMINI_API_KEY (and optionally GEMINI_MODEL_NAME) then restart server.\n\n" +
          (json.error || "Gemini not configured")
        );
        return;
      }

      setMessage("Failed to generate. Check console/server logs.", "error");
      showError(json.error || "Unknown error");
    } catch (e) {
      console.error(e);
      setMessage("Error while generating.", "error");
      showError(e.message || String(e));
    } finally {
      confirmBtn.disabled = false;
    }
  });

  // Boot
  try {
    setControlsForLive();
    await startCamera();
    detectLoop();
    setMessage("Camera started. Smile and the Capture button will enable automatically.", "muted");
  } catch (e) {
    console.error(e);
    setMessage("Camera access failed: " + e.message, "error");
    showError("Allow camera access in browser, then refresh.");
  }
})();
