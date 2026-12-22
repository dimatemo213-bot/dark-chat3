/* Narrative Engine V1 — deterministic procedural storyteller.
   No LLM, no network requests. It describes only facts grounded in the
   player's latest move and the supplied scene/history/cards/memory. */
(function (root) {
  "use strict";

  const VERSION = "1.0.0";
  const RX = {
    speech: /(?:^|\n)\s*["«“]([^"»”\n]{1,500})["»”]/,
    verbs: [
      { re: /\b(подход|приближа|подош[её]л|подошла)\b/i, kind: "approach" },
      { re: /\b(отход|отступ|отош[её]л|отошла|удаля)\b/i, kind: "retreat" },
      { re: /\b(смотр|гляд|осматрива|замеча|увидел|увидела)\b/i, kind: "look" },
      { re: /\b(спрос|говор|произн[её]с|сказал|сказала|ответил|ответила)\b/i, kind: "talk" },
      { re: /\b(улыб|усмех|кив|поклон)\b/i, kind: "gesture" },
      { re: /\b(бер[её]|поднял|подняла|взял|взяла|положил|положила|отдал|отдала)\b/i, kind: "item" },
      { re: /\b(удар|атак|толк|схват|замах|выстрел|защитил|защитила)\b/i, kind: "combat" },
      { re: /\b(открыл|открыла|закрыл|закрыла|вош[её]л|вошла|выш[её]л|вышла)\b/i, kind: "movement" },
      { re: /\b(сел|села|встал|встала|присел|присела|остановил|остановила)\b/i, kind: "posture" }
    ]
  };

  function clean(value) { return String(value == null ? "" : value).replace(/\u0000/g, "").trim(); }
  function messageText(m) {
    if (!m) return "";
    const v = m.text != null ? m.text : m.content;
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return v.map(x => x && x.text || "").join(" ");
    return "";
  }
  function latestPlayer(history) {
    const a = Array.isArray(history) ? history : [];
    for (let i = a.length - 1; i >= 0; i--) {
      const role = clean(a[i] && a[i].role).toLowerCase();
      if (role === "user" || role === "player") return clean(messageText(a[i]));
    }
    return "";
  }
  function latestNarration(history) {
    const a = Array.isArray(history) ? history : [];
    for (let i = a.length - 1; i >= 0; i--) {
      const role = clean(a[i] && a[i].role).toLowerCase();
      if (role === "ai" || role === "assistant") return clean(messageText(a[i]));
    }
    return "";
  }
  function classify(text) {
    const s = clean(text);
    for (const item of RX.verbs) if (item.re.test(s)) return item.kind;
    if (/[?？]/.test(s)) return "question";
    if (RX.speech.test(s)) return "talk";
    return "neutral";
  }
  function extractQuoted(text) {
    const m = clean(text).match(RX.speech);
    return m ? clean(m[1]) : "";
  }
  function extractNames(text, cards) {
    const src = clean(text);
    const found = [];
    (Array.isArray(cards) ? cards : []).forEach(card => {
      const name = clean(card && (card.name || card.title));
      if (name && name.length > 1 && src.toLocaleLowerCase().includes(name.toLocaleLowerCase()) && !found.includes(name)) found.push(name);
    });
    return found.slice(0, 4);
  }
  function sceneFacts(history, cards, memory) {
    const facts = [];
    const seen = new Set();
    const add = v => {
      const t = clean(v);
      if (t && !seen.has(t)) { seen.add(t); facts.push(t); }
    };
    (Array.isArray(cards) ? cards : []).forEach(c => {
      if (!c) return;
      const name = clean(c.name || c.title);
      const body = clean(c.text || c.description);
      if (name && body) add(name + ": " + body.slice(0, 500));
    });
    if (memory && typeof memory === "object") {
      const w = memory.working || {};
      add(w.summary);
      (Array.isArray(memory.events) ? memory.events : []).slice(-5).forEach(e => add(e && (e.text || e.summary)));
    }
    (Array.isArray(history) ? history : []).slice(-8).forEach(m => {
      if (m && (m.role === "ai" || m.role === "assistant")) add(messageText(m).slice(-900));
    });
    return facts.slice(-12);
  }
  function sentenceFor(kind, move, previous) {
    const quoted = extractQuoted(move);
    const first = move.split(/[.!?\n]/).map(clean).filter(Boolean)[0] || move;
    const compact = first.length > 260 ? first.slice(0, 257) + "…" : first;
    const lead = {
      approach: "Действие меняет дистанцию между участниками сцены.",
      retreat: "Дистанция увеличивается; происходящее остаётся в рамках уже сложившейся ситуации.",
      look: "Внимание сосредоточено на том, что уже находится перед персонажем.",
      talk: quoted ? "Слова прозвучали в пределах текущего разговора." : "Реплика становится частью текущего разговора.",
      gesture: "Жест добавляет новый оттенок к уже происходящему взаимодействию.",
      item: "Действие с предметом учитывается как часть текущей сцены.",
      combat: "Действие переводит взаимодействие в физическое противостояние; результат не предполагается без установленных условий.",
      movement: "Меняется положение персонажа в пределах описанного действия.",
      posture: "Поза и положение персонажа меняются.",
      question: "Вопрос остаётся обращённым к участникам текущего разговора.",
      neutral: "Действие становится следующим звеном текущей сцены."
    }[kind] || "Действие становится следующим звеном текущей сцены.";
    // Keep the output factual: no invented NPC reactions, locations or outcomes.
    const out = [lead, "Игрок: «" + compact.replace(/[«»"]/g, "'") + "»."];
    if (previous) out.push("Сцена продолжается с учётом уже описанного положения дел; новые обстоятельства не добавляются.");
    return out.join(" ");
  }
  function generate(input) {
    const o = input || {};
    const history = Array.isArray(o.history) ? o.history : [];
    const move = clean(o.playerMove) || latestPlayer(history);
    if (!move) return { ok: false, text: "", reason: "no-player-move", kind: "neutral" };
    const previous = latestNarration(history);
    const cards = Array.isArray(o.cards) ? o.cards : [];
    const names = extractNames(move, cards);
    const facts = sceneFacts(history, cards, o.memory);
    const kind = classify(move);
    let text = sentenceFor(kind, move, previous);
    if (names.length) text += " Упомянутые участники или объекты: " + names.join(", ") + ".";
    if (facts.length) text += " Контекст сохранён без добавления новых фактов.";
    return { ok: true, text, kind, grounded: true, usedFacts: facts.length, names, version: VERSION };
  }
  function analyze(input) {
    const o = input || {};
    const history = Array.isArray(o.history) ? o.history : [];
    const move = clean(o.playerMove) || latestPlayer(history);
    return Object.freeze({
      hasPlayerMove: !!move,
      kind: classify(move),
      quotedSpeech: extractQuoted(move),
      mentionedKnownNames: extractNames(move, o.cards),
      previousNarration: !!latestNarration(history)
    });
  }
  root.DarkProceduralNarrative = Object.freeze({
    version: VERSION, generate, analyze, classify, latestPlayer, latestNarration
  });
})(window);
