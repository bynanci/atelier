interface Recognizer {
  processLocally:boolean;lang:string;interimResults:boolean;continuous:boolean
  onresult:(e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void
  onend:()=>void;onerror:()=>void;start(track:MediaStreamTrack):void;stop():void;abort():void
}
interface LocalSpeech {
  new():Recognizer
  available(opts:{langs:string[],processLocally:true}):Promise<string>
}
type SpeechWindow= Window & {SpeechRecognition?:LocalSpeech, webkitSpeechRecognition?:LocalSpeech, webkitAudioContext?:typeof AudioContext}
type Listen = {values:number[],before:string,started:boolean,stream?:MediaStream|null, context?:AudioContext|null,
  timer?:ReturnType<typeof setInterval>,timeout?:ReturnType<typeof setTimeout>,finalize?:ReturnType<typeof setTimeout>,
  stopping?:boolean,hasWords?:boolean,limited?:boolean,recognition?:Recognizer}
interface Controls {button:HTMLButtonElement,status:HTMLElement,reset:HTMLButtonElement,words:HTMLTextAreaElement,language:()=>string,change:()=>void}

const interval = 50;
const maxMs = 30000;

function intensity(samples:Float32Array) {
  let power = 0;
  for (const v of samples) power += v * v;
  const rms = Math.sqrt(power / samples.length);
  // Suppress the room floor. Quantise voiced frames to eight ink weights.
  return rms > 0.012 ? Math.min(8, Math.ceil(1.9 * Math.log2(rms / 0.012))) : 0;
}

// Give each breath its own stretch of paper. Bridge very short closures
// inside words but preserve pauses >= 200 ms, including at either end.
function cadence(values:number[]) {
  if (!values.some(Boolean)) return null;
  const beats = values.slice();
  let previous = -1;
  for (let i = 0; i < beats.length; i++) {
    if (!beats[i]) continue;
    if (previous >= 0 && i - previous <= 4) {
      for (let j = previous + 1; j < i; j++) beats[j] = Math.min(beats[i], beats[previous]);
    }
    previous = i;
  }
  return beats;
}

function attach({ button, status, reset, words, language, change }:Controls) {
  let active:Listen|null = null,
    beats:number[]|null = null,
    state:keyof typeof messages|"" = "";
  const messages = {
    checking: ["正在確認本機語音支援。", "Checking on-device speech support."],
    permission: [
      "只在本機辨識。允許麥克風後，最多說 30 秒。",
      "On-device only. Allow the microphone for up to 30 seconds.",
    ],
    speaking: ["正在聽。再按一次停止，或直接打字。", "Listening. Tap again to stop, or start typing."],
    finishing: ["正在整理逐字稿。", "Finishing the transcript."],
    ready: [
      "請先改寫逐字稿。落筆時，停頓處會留白，音量會改變筆觸粗細。",
      "Edit the transcript first. Pauses leave space and volume changes stroke weight.",
    ],
    text: ["可以直接編輯文字。", "You can edit the words here."],
    limit: [
      "文字已滿，超出的部分沒有加入。可以直接編輯。",
      "Text limit reached. Extra words were omitted. Edit here.",
    ],
    fallback: [
      "這裡無法在本機聽寫。請直接打字，文字會留在裝置上。",
      "On-device speech is unavailable. Type here. Your words stay on this device.",
    ],
  };
  function show(next:keyof typeof messages|"") {
    state = next;
    const zh = language() === "zh";
    button.setAttribute("aria-pressed", String(!!active));
    button.querySelector("span")!.textContent = active
      ? zh
        ? "停止"
        : "Stop"
      : zh
        ? "本機聽寫"
        : "Speak locally";
    status.hidden = !state;
    status.textContent = state ? messages[state][zh ? 0 : 1] : "";
    reset.hidden = !beats && !active;
  }

  function release(s:Listen) {
    clearInterval(s.timer);
    clearTimeout(s.timeout);
    if (s.stream) {
      for (const track of s.stream.getTracks()) track.stop();
      s.stream = null;
    }
    if (s.context) {
      s.context.close().catch(() => {});
      s.context = null;
    }
  }

  function finish(s:Listen|null, message?:keyof typeof messages, abort = true) {
    if (!s || active !== s) return;
    active = null;
    clearTimeout(s.finalize);
    release(s);
    if (abort && s.started) {
      try {
        s.recognition?.abort();
      } catch {
        /* The local engine already ended. */
      }
    }
    if (s.hasWords) beats = cadence(s.values);
    s.values.length = 0;
    show(s.limited ? "limit" : (message ?? (s.hasWords ? (beats ? "ready" : "text") : "fallback")));
  }

  function stop() {
    const s = active;
    if (!s) return;
    if (!s.started || s.stopping) return finish(s, "text");
    s.stopping = true;
    show("finishing");
    // Release the mic now. Let a local engine deliver its last partial result.
    s.finalize = setTimeout(() => finish(s), 1500);
    try {
      s.recognition?.stop();
    } catch {
      finish(s);
    }
    release(s);
  }

  async function toggle() {
    if (active) return stop();
    if (words.value.length >= words.maxLength) return show("limit");
    const s:Listen = { before: words.value, values: [], started: false };
    active = s;
    show("checking");
    s.timeout = setTimeout(() => finish(s, "fallback"), maxMs);
    try {
      const local=window as SpeechWindow;
    const Speech=local.SpeechRecognition||local.webkitSpeechRecognition;
      const Audio = window.AudioContext || local.webkitAudioContext;
      const lang = language() === "zh" ? "zh-TW" : "en-US";
      if (!window.isSecureContext || !Speech?.available || !Audio || !navigator.mediaDevices?.getUserMedia)
        return finish(s, "fallback");
      const recognition = new Speech();
      if (!("processLocally" in recognition)) return finish(s, "fallback");
      recognition.processLocally = true;
      if (recognition.processLocally !== true) return finish(s, "fallback");
      // Never auto-install language packs or use the browser's remote recogniser.
      const available = await Speech.available({ langs: [lang], processLocally: true });
      if (active !== s) return;
      if (available !== "available") return finish(s, "fallback");
      show("permission");
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (active !== s) return release(s);
      const track = s.stream.getAudioTracks()[0];
      if (!track || track.readyState !== "live") return finish(s, "fallback");
      s.context = new Audio();
      if (s.context.state === "suspended") await s.context.resume();
      if (active !== s) return;
      const analyser = s.context.createAnalyser();
      analyser.fftSize = 2048;
      s.context.createMediaStreamSource(s.stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.onresult = (event) => {
        if (active !== s) return;
        // A Web Speech event contains the complete list for this session.
        const raw = Array.from(event.results, (r) => r[0].transcript).join("");
        if (!raw.trim()) return;
        const sep = s.before && !/\s$/.test(s.before) ? "\n" : "";
        const value = s.before + sep + raw;
        s.limited = value.length > words.maxLength;
        words.value = value.slice(0, words.maxLength).replace(/[\uD800-\uDBFF]$/, "");
        s.hasWords = !!words.value.slice(s.before.length).trim();
        change();
        if (s.limited && !s.stopping) stop();
      };
      recognition.onend = () => finish(s, undefined, false);
      recognition.onerror = () => finish(s, s.hasWords ? undefined : "fallback");
      track.onended = () => {
        if (!s.stopping) finish(s);
      };
      s.recognition = recognition;
      clearTimeout(s.timeout);
      s.timeout = setTimeout(stop, maxMs);
      s.timer = setInterval(() => {
        if (active !== s || s.stopping) return;
        try {
          analyser.getFloatTimeDomainData(samples);
          s.values.push(intensity(samples));
        } catch {
          finish(s);
        }
      }, interval);
      s.started = true;
      show("speaking");
      recognition.start(track);
    } catch {
      finish(s, "fallback");
    }
  }

  function cancel() {
    finish(active, "text");
  }
  function restore(saved:number[]|null = null) {
    cancel();
    beats = saved;
    show(beats ? "ready" : "");
  }

  button.onclick = toggle;
  reset.onclick = () => {
    restore();
    words.focus();
  };
  words.addEventListener("input", () => {
    cancel();
    if (!words.value.trim()) restore();
    else if (!beats) show("");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancel();
  });
  window.addEventListener("pagehide", cancel);
  show("");
  return { cancel, restore, refresh: () => show(state), cadence: () => beats, listening: () => !!active };
}
export default {attach,cadence,intensity}
