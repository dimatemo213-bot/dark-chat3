/* Narrative AI V1 — provider adapter.
   Uses the existing OpenAI-compatible callApi transport; no second fetch path,
   no extra API key and no changes to the separate memory model. */
(function (root) {
  "use strict";
  const MODEL_ID = "nvidia/nemotron-3.5-lightning:free";
  function isNarrativeModel(model) {
    return !!model && String(model.id || "") === MODEL_ID;
  }
  function requestOptions(model) {
    if (!isNarrativeModel(model)) return null;
    // The narrative model should spend its output budget on the scene, not a
    // separate visible reasoning trace. The provider remains OpenRouter.
    return { reasoning: { enabled: false }, include_reasoning: false };
  }
  root.DarkNarrativeProvider = Object.freeze({
    modelId: MODEL_ID,
    isNarrativeModel,
    requestOptions
  });
})(window);
