/* Narrative AI V1 — compact scene context helpers.
   Canon, cards and long-term facts continue to come from memV4. */
(function (root) {
  "use strict";
  function textOf(message) {
    if (!message) return "";
    const value = message.text != null ? message.text : message.content;
    if (typeof value === "string") return value.trim();
    if (Array.isArray(value)) return value.map((part) => part && part.text || "").join("\n").trim();
    return "";
  }
  function latestPlayerMove(history) {
    const list = Array.isArray(history) ? history : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const role = String(list[i] && list[i].role || "").toLowerCase();
      if (role === "user" || role === "player") return textOf(list[i]);
    }
    return "";
  }
  function latestNarratorReply(history) {
    const list = Array.isArray(history) ? history : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const role = String(list[i] && list[i].role || "").toLowerCase();
      if (role === "ai" || role === "assistant") return textOf(list[i]);
    }
    return "";
  }
  function buildSceneAnchor(history) {
    const move = latestPlayerMove(history);
    const previous = latestNarratorReply(history);
    if (!move) return "";
    return [
      "[ЯКОРЬ ТЕКУЩЕГО ХОДА]",
      "Последнее действие/сообщение игрока (сохраняй намерение, не дополняй его действиями за игрока):",
      move.slice(0, 5000),
      previous ? "Последний ответ повествователя (продолжай непосредственно после него, не повторяй):\n" + previous.slice(-3500) : ""
    ].filter(Boolean).join("\n");
  }
  root.DarkNarrativeContext = Object.freeze({ buildSceneAnchor, latestPlayerMove });
})(window);
