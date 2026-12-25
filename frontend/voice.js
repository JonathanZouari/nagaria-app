// One voice conversation with the agent over WebRTC. The backend opens it, so there is no key here.
// `on` gets: state(name), caption(text), heard(text, slot), slot(), said(text), tool(name, args) and ended(message).
export async function startCall({ open, on }) {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const pc = new RTCPeerConnection(), sound = new Audio(), slots = new Map();
  let over = false, timer = 0, caption = "";
  sound.autoplay = true;
  const events = pc.createDataChannel("oai-events");
  const send = (event) => { if (events.readyState === "open") events.send(JSON.stringify(event)); };
  const write = (role, text) => send({ type: "conversation.item.create", item: { type: "message", role, content: [{ type: "input_text", text }] } });
  function stop(message = "") {
    if (over) return;
    over = true; clearTimeout(timer);
    mic.getTracks().forEach((t) => t.stop()); pc.close(); sound.srcObject = null;
    on.ended(message);
  }

  async function runTools(calls) {
    for (const c of calls) {
      let output;
      try { output = await on.tool(c.name, JSON.parse(c.arguments || "{}")); }
      catch (e) { console.error("Agent action failed:", c.name, e.name); output = { problems: ["הפעולה לא הצליחה. נסו שוב או המשיכו בכפתורים."] }; }
      send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: c.call_id, output: JSON.stringify(output) } });
    }
    send({ type: "response.create" });
  }
  const handle = {
    "input_audio_buffer.speech_started": () => on.state("listening"),
    "input_audio_buffer.speech_stopped": () => on.state("thinking"),
    "input_audio_buffer.committed": (e) => slots.set(e.item_id, on.slot()), // keeps the order: the text arrives after the answer started
    "conversation.item.input_audio_transcription.completed": (e) => on.heard(e.transcript.trim(), slots.get(e.item_id)),
    "output_audio_buffer.started": () => on.state("speaking"),
    "output_audio_buffer.stopped": () => on.state("listening"),
    "output_audio_buffer.cleared": () => on.state("listening"),
    "response.created": () => { caption = ""; },
    "response.output_audio_transcript.delta": (e) => on.caption(caption += e.delta),
    "response.output_audio_transcript.done": (e) => { caption = ""; on.said(e.transcript.trim()); },
    "response.done": (e) => {
      const calls = (e.response.output ?? []).filter((i) => i.type === "function_call" && i.status === "completed");
      if (calls.length) runTools(calls);
      else if (e.response.status === "failed") { console.error("Agent answer failed:", e.response.status_details?.error?.code); on.state("listening"); }
    },
    error: (e) => console.error("Voice error:", e.error?.code ?? e.error?.type),
  };
  events.onmessage = (m) => { if (!over) { const e = JSON.parse(m.data); handle[e.type]?.(e); } };
  events.onclose = () => stop("השיחה הסתיימה. אפשר להמשיך בכתב.");
  pc.ontrack = (e) => { sound.srcObject = e.streams[0]; };
  pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") stop("השיחה נותקה. אפשר להמשיך בכתב או לנסות שוב."); };

  try {
    mic.getTracks().forEach((t) => pc.addTrack(t, mic));
    await pc.setLocalDescription(await pc.createOffer());
    const { sdp, max_seconds } = await open(pc.localDescription.sdp);
    const ready = new Promise((resolve, reject) => { events.onopen = resolve; setTimeout(() => reject(new Error("השיחה לא נפתחה. אפשר לנסות שוב או להמשיך בכתב.")), 15000); });
    await pc.setRemoteDescription({ type: "answer", sdp });
    await ready;
    timer = setTimeout(() => stop("הגענו לזמן המרבי לשיחה. אפשר להמשיך בכתב, והארון נשמר."), max_seconds * 1000);
  } catch (e) { stop(); throw e; }
  return {
    stop,
    greet: () => send({ type: "response.create" }),
    tell: (text) => write("system", text),
    type: (text) => { write("user", text); send({ type: "response.create" }); },
  };
}
