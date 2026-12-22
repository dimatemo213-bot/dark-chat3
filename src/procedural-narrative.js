/* Narrative Engine V1.1 — deterministic prose composer.
   No LLM, no network requests. It may elaborate wording, never events.
   Only the player's submitted action is treated as a new event. */
(function (root) {
  "use strict";

  const VERSION = "1.2.0";
  const RX = {
    quote: /["«“]([^"»”\n]{1,700})["»”]/,
    kinds: [
      ["approach", /(подош[её]л|подошла|приблизил(?:ся|ась)|подходит|подош[её]ли|направил(?:ся|ась)|направляется)/i],
      ["retreat", /(отош[её]л|отошла|отступил(?:а)?|удалил(?:ся|ась)|отходит|отступает)/i],
      ["look", /(посмотрел(?:а)?|оглядел(?:ся|ась)|осмотрел(?:а)?|всмотрел(?:ся|ась)|заметил(?:а)?|увидел(?:а)?|разглядывает|смотрит)/i],
      ["talk", /(сказал(?:а)?|произн[её]с(?:ла)?|спросил(?:а)?|ответил(?:а)?|произносит|говорит|обратил(?:ся|ась))/i],
      ["gesture", /(улыбнул(?:ся|ась)|усмехнул(?:ся|ась)|кивнул(?:а)?|поклонил(?:ся|ась)|махнул(?:а)?|пожал плечами)/i],
      ["item", /(взял(?:а)?|поднял(?:а)?|положил(?:а)?|передал(?:а)?|отдал(?:а)?|достал(?:а)?|убрал(?:а)?|открыл(?:а)?|закрыл(?:а)?)/i],
      ["combat", /(ударил(?:а)?|атаковал(?:а)?|толкнул(?:а)?|схватил(?:а)?|замахнул(?:ся|ась)|выстрелил(?:а)?|парировал(?:а)?|защитил(?:а)?)/i],
      ["movement", /(вош[её]л|вошла|выш[её]л|вышла|переш[её]л|перешла|пересёк|пересекла|прош[её]л|прошла)/i],
      ["posture", /(сел(?:а)?|встал(?:а)?|присел(?:а)?|опустил(?:ся|ась)|остановил(?:ся|ась)|наклонил(?:ся|ась))/i]
    ]
  };

  const clean = v => String(v == null ? "" : v).replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
  function textOf(m) {
    if (!m) return "";
    const v = m.text != null ? m.text : m.content;
    if (typeof v === "string") return v;
    return Array.isArray(v) ? v.map(x => x && x.text || "").join(" ") : "";
  }
  function roleOf(m) { return clean(m && (m.role || m.sender)).toLowerCase(); }
  function latestPlayer(history) {
    const a = Array.isArray(history) ? history : [];
    for (let i = a.length - 1; i >= 0; i--) if (["user", "player"].includes(roleOf(a[i]))) return clean(textOf(a[i]));
    return "";
  }
  function latestNarration(history) {
    const a = Array.isArray(history) ? history : [];
    for (let i = a.length - 1; i >= 0; i--) if (["ai", "assistant"].includes(roleOf(a[i]))) return clean(textOf(a[i]));
    return "";
  }
  function classify(text) {
    const s = clean(text);
    for (const [kind, re] of RX.kinds) if (re.test(s)) return kind;
    if (RX.quote.test(s)) return "talk";
    if (/[?？]/.test(s)) return "question";
    return "neutral";
  }
  function quoteOf(text) { const m = clean(text).match(RX.quote); return m ? clean(m[1]) : ""; }
  function cardsMentioned(text, cards) {
    const s = clean(text).toLocaleLowerCase();
    return (Array.isArray(cards) ? cards : []).filter(c => {
      const n = clean(c && c.name);
      return n.length > 1 && s.includes(n.toLocaleLowerCase());
    }).slice(0, 5);
  }
  function hash(s) { let h = 2166136261; for (let i=0;i<s.length;i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  function choose(list, seed) { return list[hash(seed) % list.length]; }
  function trimMove(move) {
    let s = clean(move).replace(/^(?:игрок|персонаж)\s*:\s*/i, "");
    s = s.replace(/[\s.!?]+$/, "");
    return s.length > 320 ? s.slice(0, 317) + "…" : s;
  }
  function firstSentence(s) { const m = clean(s).match(/^.*?[.!?](?:\s|$)/); return m ? m[0].trim() : clean(s); }
  function prose(kind, move, previous) {
    // A procedural engine must not pretend to know outcomes it cannot infer.
    // Keep the player's action intact and add only restrained, non-event framing.
    const cleanMove = trimMove(move);
    if (!cleanMove) return "";
    const hasEnding = /[.!?…»”]$/.test(cleanMove);
    let result = cleanMove + (hasEnding ? "" : ".");
    const prior = clean(previous);
    if (prior) {
      // Avoid boilerplate continuity lines: the action itself is the continuation.
      // A tiny category label is exposed as metadata instead of artificial prose.
      result = result.replace(/\\s+/g, " ").trim();
    }
    return result;
  }
  function generate(input) {
    const o = input || {};
    const history = Array.isArray(o.history) ? o.history : [];
    const move = clean(o.playerMove) || latestPlayer(history);
    if (!move) return { ok:false, text:"", reason:"no-player-move", kind:"neutral" };
    const previous = latestNarration(history);
    const cards = Array.isArray(o.cards) ? o.cards : [];
    const mentioned = cardsMentioned(move, cards);
    const kind = classify(move);
    let text = prose(kind, move, previous);
    // Mention only cards explicitly named by the player. Never infer that an NPC
    // is present or make them speak/react merely because a card exists.

    return {
      ok:true, text, kind, grounded:true, usedFacts: mentioned.length,
      mentionedCards: mentioned.map(c => clean(c.id || c.name)), version:VERSION,
      limits:["no-invented-events","no-autonomous-npc-reactions","player-agency-preserved","no-inferred-outcomes"]
    };
  }
  function analyze(input) {
    const o = input || {};
    const history = Array.isArray(o.history) ? o.history : [];
    const move = clean(o.playerMove) || latestPlayer(history);
    return Object.freeze({
      hasPlayerMove:!!move, kind:classify(move), quotedSpeech:quoteOf(move),
      mentionedCards:cardsMentioned(move,o.cards).map(c=>clean(c.name)),
      previousNarration:!!latestNarration(history)
    });
  }
  root.DarkProceduralNarrative = Object.freeze({
    version:VERSION, generate, analyze, classify, latestPlayer, latestNarration
  });
})(window);
