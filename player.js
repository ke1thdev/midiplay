(function () {
  "use strict";

  const { parseMidi, clamp, clock, lowerBound } = MidiPlayerMidi;
  const audio = MidiPlayerSynth;
  const ids = [
    "choose", "file", "drop", "songTitle", "songMeta", "error", "notes",
    "overview", "overviewEmpty", "overviewHint", "playhead", "seek", "elapsed",
    "total", "play", "playLabel", "restart", "volume", "seekFill", "lyrics", "lyricBadge", "lyricFoot"
  ];
  const ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));

  let song = null;
  let playing = false;
  let starting = false;
  let position = 0;
  let anchorPosition = 0;
  let anchorTime = 0;
  let nextNote = 0;
  let timer = null;
  let frame = null;
  let scrubbing = false;
  let loadVersion = 0;
  let lyricTokens = [];
  let lyricLines = [];
  let lastLyric = -2;
  let currentLine = -1;

  function getPosition() {
    if (!playing || !song) return position;
    return clamp(anchorPosition + Math.max(0, audio.currentTime - anchorTime), 0, song.duration);
  }

  function schedule() {
    if (!playing || !song) return;
    const pos = getPosition();
    const horizon = pos + .2;
    const now = audio.currentTime;
    while (nextNote < song.notes.length && song.notes[nextNote].start < horizon) {
      const note = song.notes[nextNote++];
      if (note.end <= pos) continue;
      const when = Math.max(now + .004, anchorTime + note.start - anchorPosition);
      audio.playNote(note, when, note.end - Math.max(note.start, pos));
    }
  }

  function setPlaybackState(isPlaying) {
    ui.play.classList.toggle("is-playing", isPlaying);
    ui.playLabel.textContent = isPlaying ? "Pause" : "Play";
  }

  function startAt(pos) {
    audio.stop();
    clearInterval(timer);
    position = clamp(pos, 0, song.duration);
    anchorPosition = position;
    anchorTime = audio.currentTime + .035;
    nextNote = lowerBound(song.notes, position, "start");
    playing = true;
    // Restore notes already sounding at the seek position.
    for (let i = 0; i < nextNote; i++) {
      const note = song.notes[i];
      if (note.end > position) audio.playNote(note, anchorTime, note.end - position);
    }
    schedule();
    timer = setInterval(schedule, 35);
    setPlaybackState(true);
    render(position);
    if (frame === null) frame = requestAnimationFrame(tick);
  }

  function pause() {
    if (playing) position = getPosition();
    playing = false;
    clearInterval(timer);
    timer = null;
    audio.stop();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    setPlaybackState(false);
    render(position);
  }

  async function toggle() {
    if (!song || starting) return;
    if (playing) {
      pause();
      return;
    }
    const selected = song;
    starting = true;
    ui.play.disabled = true;
    try {
      await audio.resume(Number(ui.volume.value));
      if (song === selected && !playing) {
        startAt(position >= song.duration - .02 ? 0 : position);
      }
    } catch (error) {
      showError(error.message || "Audio could not start. Please try again.");
    } finally {
      starting = false;
      ui.play.disabled = !song;
    }
  }

  function seekTo(pos) {
    if (!song) return;
    pos = clamp(pos, 0, song.duration);
    if (playing && pos < song.duration - .01) {
      startAt(pos);
    } else {
      if (playing) pause();
      position = pos;
      render(pos);
    }
  }

  function tick() {
    frame = null;
    if (!playing || !song) return;
    const pos = getPosition();
    if (!scrubbing) render(pos);
    if (pos >= song.duration) {
      pause();
      position = song.duration;
      render(position);
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function render(pos, preview = false) {
    ui.elapsed.textContent = clock(pos);
    if (!song) return;
    if (!preview) ui.seek.value = String(pos);
    ui.seekFill.style.width = (100 * pos / song.duration) + "%";
    ui.playhead.style.left = Math.min(99.8, 100 * pos / song.duration) + "%";
    updateLyrics(pos);
  }

  function drawOverview() {
    const canvas = ui.notes;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const theme = getComputedStyle(document.documentElement);
    ctx.strokeStyle = theme.getPropertyValue("--plot-grid").trim();
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const y = Math.round(height * i / 4) + .5;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    for (let i = 1; i < 8; i++) {
      const x = Math.round(width * i / 8) + .5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    ctx.stroke();
    if (!song) return;

    // Percussion is excluded from the pitch display unless it is the only part.
    let notes = song.notes.filter(note => note.ch !== 9);
    if (!notes.length) notes = song.notes;
    let low = 127, high = 0;
    for (const note of notes) {
      low = Math.min(low, note.pitch);
      high = Math.max(high, note.pitch);
    }
    low = Math.max(0, low - 2);
    high = Math.min(127, high + 2);
    const row = (height - 8) / Math.max(1, high - low + 1);
    ctx.fillStyle = theme.getPropertyValue("--plot-note").trim();
    for (const note of notes) {
      const x = note.start / song.duration * width;
      const w = Math.max(1, (note.end - note.start) / song.duration * width);
      const y = 4 + (high - note.pitch) * row;
      ctx.fillRect(x, y, w, Math.max(1.4, row - .5));
    }
  }

  function buildLyrics() {
    ui.lyrics.replaceChildren();
    lyricTokens = [];
    lyricLines = [];
    lastLyric = -2;
    currentLine = -1;
    if (!song.lyrics.length) {
      const empty = document.createElement("p");
      empty.className = "lyrics-empty";
      empty.textContent = "This file has no embedded timed lyrics.";
      ui.lyrics.append(empty);
      ui.lyricBadge.textContent = "No lyrics";
      ui.lyricFoot.textContent = "No timed lyric cues found";
      return;
    }

    let line = null;
    let lineText = "";
    function breakLine() {
      line = null;
      lineText = "";
    }
    function append(text, time) {
      if (!text || (!line && /^\s+$/.test(text))) return;
      if (!line) {
        line = document.createElement("div");
        line.className = "lyric-line";
        ui.lyrics.append(line);
        lyricLines.push(line);
      }
      const span = document.createElement("span");
      span.textContent = text;
      line.append(span);
      lyricTokens.push({ time, el: span, line: lyricLines.length - 1 });
      lineText += text;
    }
    for (const cue of song.lyrics) {
      // Karaoke files commonly use slashes and backslashes for line breaks.
      const parts = cue.text.split(/([\\\/\r\n])/);
      for (const part of parts) {
        if (!part) continue;
        if (/^[\\\/\r\n]$/.test(part)) {
          if (part !== "/" || lineText.trim().length >= 22 || /[,.;!?]$/.test(lineText.trim())) breakLine();
          else if (lineText && !/\s$/.test(lineText)) append(" ", cue.time);
          continue;
        }
        for (const piece of part.split(/(\s+)/)) {
          if (!piece) continue;
          if (/^\s+$/.test(piece)) {
            if (lineText.length >= 43) breakLine();
            else if (lineText && !/\s$/.test(lineText)) append(" ", cue.time);
          } else append(piece, cue.time);
        }
      }
    }
    ui.lyrics.scrollTop = 0;
    ui.lyricBadge.textContent = "Synced";
    ui.lyricFoot.textContent = song.lyrics.length.toLocaleString() + " timed lyric cues";
    updateLyrics(0);
  }

  function updateLyrics(pos) {
    if (!lyricTokens.length) return;
    let left = 0, right = lyricTokens.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (lyricTokens[middle].time <= pos) left = middle + 1;
      else right = middle;
    }
    const index = left - 1;
    if (index === lastLyric) return;
    lastLyric = index;
    const activeTime = index >= 0 ? lyricTokens[index].time : -1;
    for (let i = 0; i < lyricTokens.length; i++) {
      const token = lyricTokens[i];
      token.el.className = i <= index ? (token.time === activeTime ? "active" : "past") : "";
    }
    const nextLine = index >= 0 ? lyricTokens[index].line : -1;
    if (nextLine === currentLine) return;
    if (currentLine >= 0) lyricLines[currentLine].classList.remove("current");
    currentLine = nextLine;
    if (nextLine < 0) {
      ui.lyrics.scrollTop = 0;
      return;
    }
    const el = lyricLines[nextLine];
    el.classList.add("current");
    const top = el.getBoundingClientRect().top - ui.lyrics.getBoundingClientRect().top + ui.lyrics.scrollTop;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ui.lyrics.scrollTo({ top: Math.max(0, top - ui.lyrics.clientHeight * .27), behavior: playing && !reduced ? "smooth" : "auto" });
  }

  function showError(message) {
    ui.error.textContent = message;
    ui.error.hidden = false;
  }

  async function loadFile(file) {
    if (!file) return;
    const version = ++loadVersion;
    try {
      const parsed = parseMidi(await file.arrayBuffer());
      if (version !== loadVersion) return;
      pause();
      song = parsed;
      position = 0;
      anchorPosition = 0;
      nextNote = 0;
      scrubbing = false;
      ui.songTitle.textContent = file.name.replace(/\.(mid|midi)$/i, "");
      ui.songMeta.textContent = "MIDI type " + song.format + " · " + song.tracks + " track" +
        (song.tracks === 1 ? "" : "s") + " · " + song.notes.length.toLocaleString() + " notes";
      ui.seek.max = String(song.duration);
      ui.seek.value = "0";
      ui.total.textContent = clock(song.duration);
      ui.play.disabled = false;
      ui.restart.disabled = false;
      ui.seek.disabled = false;
      ui.error.hidden = true;
      ui.overview.classList.add("loaded");
      ui.overviewEmpty.hidden = true;
      ui.playhead.hidden = false;
      ui.overviewHint.textContent = "Click to seek";
      buildLyrics();
      render(0);
      drawOverview();
    } catch (error) {
      if (version === loadVersion) showError(error.message || "Could not read this MIDI file.");
    }
  }

  ui.choose.addEventListener("click", () => ui.file.click());
  ui.file.addEventListener("change", () => {
    const file = ui.file.files[0];
    ui.file.value = "";
    loadFile(file);
  });
  ui.play.addEventListener("click", toggle);
  ui.restart.addEventListener("click", () => seekTo(0));
  ui.volume.addEventListener("input", () => audio.setVolume(Number(ui.volume.value)));
  ui.seek.addEventListener("input", () => {
    scrubbing = true;
    render(Number(ui.seek.value), true);
  });
  ui.seek.addEventListener("change", () => {
    const pos = Number(ui.seek.value);
    scrubbing = false;
    seekTo(pos);
  });
  ui.overview.addEventListener("click", event => {
    if (!song) return;
    const rect = ui.overview.getBoundingClientRect();
    seekTo(clamp((event.clientX - rect.left) / rect.width, 0, 1) * song.duration);
  });

  let dragDepth = 0;
  function hasFiles(event) {
    return event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files");
  }
  document.addEventListener("dragenter", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    ui.drop.classList.add("dragging");
  });
  document.addEventListener("dragover", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("dragleave", () => {
    if (dragDepth && --dragDepth === 0) ui.drop.classList.remove("dragging");
  });
  document.addEventListener("drop", event => {
    if (!event.dataTransfer || !event.dataTransfer.files.length) return;
    event.preventDefault();
    dragDepth = 0;
    ui.drop.classList.remove("dragging");
    loadFile(event.dataTransfer.files[0]);
  });
  document.addEventListener("keydown", event => {
    const target = event.target;
    if (event.code === "Space" && song && !event.repeat && !target.isContentEditable &&
        !["INPUT", "BUTTON", "TEXTAREA", "SELECT", "A"].includes(target.tagName)) {
      event.preventDefault();
      toggle();
    }
  });

  if ("ResizeObserver" in window) new ResizeObserver(drawOverview).observe(ui.overview);
  else window.addEventListener("resize", drawOverview);
  window.addEventListener("themechange", drawOverview);
  drawOverview();
})();

