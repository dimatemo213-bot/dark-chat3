/* Narrative AI V1 — provider adapter.
   Uses the existing OpenAI-compatible callApi transport; no second fetch path,
   no extra API key and no changes to the separate memory model. */
(function (root) {
  "use strict";
  const MODEL_IDS = Object.freeze([
    "nvidia/nemotron-3.5-lightning:free",
    "cognitivecomputations/dolphin-mistral-24b-venice-edition:free"
  ]);
  function isNarrativeModel(model) {
    return !!model && MODEL_IDS.includes(String(model.id || ""));
  }
  function requestOptions(model) {
    if (!isNarrativeModel(model)) return null;
    // The narrative model should spend its output budget on the scene, not a
    // separate visible reasoning trace. The provider remains OpenRouter.
    return { reasoning: { enabled: false }, include_reasoning: false };
  }
  root.DarkNarrativeProvider = Object.freeze({
    modelId: MODEL_IDS[0],
    modelIds: MODEL_IDS,
    isNarrativeModel,
    requestOptions
  });
})(window);
