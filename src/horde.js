/* AI Horde browser transport for Dark Chat 3.
   No application server or proxy: requests are made directly from the user's browser. */
(function (root) {
  "use strict";

  const API = "https://aihorde.net/api/v2";
  const ANON_KEY = "0000000000";
  const CLIENT_AGENT = "DarkChat3:1.0:anonymous";
  const POLL_MS = 2500;
  const CACHE_MS = 45000;
  const cache = new Map();

  function headers(key) {
    return {
      "Content-Type": "application/json",
      "apikey": String(key || "").trim() || ANON_KEY,
      "Client-Agent": CLIENT_AGENT
    };
  }
  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      const timer = setTimeout(resolve, ms);
      if (signal) signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  }
  function showQueue(text) {
    let el = document.getElementById("hordeQueueBadge");
    if (!el) {
      el = document.createElement("div");
      el.id = "hordeQueueBadge";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.style.cssText = "position:fixed;z-index:9999;left:50%;bottom:82px;transform:translateX(-50%);max-width:min(92vw,520px);padding:10px 14px;border:1px solid #46527a;border-radius:12px;background:rgba(14,19,34,.97);color:#e8eaf5;font:12px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px #0008;text-align:center";
      document.body.appendChild(el);
    }
    const nextText = String(text || "");
    if (el.textContent !== nextText) el.textContent = nextText;
    el.hidden = false;
  }
  function showLiveStatus(status) {
    const position = Number.isFinite(+status.queue_position) && +status.queue_position >= 0
      ? +status.queue_position
      : null;
    const waitTime = status.wait_time != null && status.wait_time !== "" && Number.isFinite(+status.wait_time)
      ? Math.ceil(+status.wait_time)
      : null;
    const queueText = position == null ? "очередь —…" : "очередь " + position + "…";
    const etaText = waitTime == null ? "" : " ожидание ~" + waitTime + " с";
    showQueue("AI Horde: " + queueText + etaText + " (может занять несколько минут)");
  }
  function hideQueue() {
    const el = document.getElementById("hordeQueueBadge");
    if (el) el.hidden = true;
  }
  async function jsonFetch(url, options) {
    const response = await fetch(url, options);
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = { message: raw }; }
    if (!response.ok) {
      const detail = data.message || data.error || data.detail || ("HTTP " + response.status);
      throw new Error("AI Horde: " + String(detail).slice(0, 300));
    }
    return data;
  }
  function workerModels(worker) {
    const list = worker && worker.models;
    if (!Array.isArray(list)) return [];
    return list.map((x) => String(x && (x.name || x.model) || x || "").trim()).filter(Boolean);
  }
  async function getLimits(modelName, force) {
    const key = String(modelName || "");
    const old = cache.get(key);
    if (!force && old && Date.now() - old.at < CACHE_MS) return old.value;
    const fallback = { maxContextLength: 4096, maxLength: 350, workers: 0, queued: null, eta: null };
    try {
      const results = await Promise.all([
        jsonFetch(API + "/workers?type=text", { headers: headers("") }),
        jsonFetch(API + "/status/models?type=text", { headers: headers("") })
      ]);
      const workers = Array.isArray(results[0]) ? results[0] : (results[0].workers || []);
      const wanted = key.toLowerCase();
      const matching = workers.filter((w) => workerModels(w).some((m) => m.toLowerCase() === wanted));
      const limits = matching.map((w) => ({
        context: +w.max_context_length || 0,
        length: +w.max_length || 0
      }));
      const modelRows = Array.isArray(results[1]) ? results[1] : (results[1].models || []);
      const modelRow = modelRows.find((m) => String(m.name || "").toLowerCase() === wanted);
      const contexts = limits.map((x) => x.context).filter((x) => x > 0);
      const lengths = limits.map((x) => x.length).filter((x) => x > 0);
      const value = {
        maxContextLength: contexts.length ? Math.min.apply(null, contexts) : fallback.maxContextLength,
        maxLength: lengths.length ? Math.min.apply(null, lengths) : fallback.maxLength,
        workers: modelRow && modelRow.count != null && Number.isFinite(+modelRow.count) ? +modelRow.count : matching.length,
        jobs: modelRow && modelRow.jobs != null && Number.isFinite(+modelRow.jobs) ? +modelRow.jobs : null,
        queued: modelRow && modelRow.queued != null && Number.isFinite(+modelRow.queued) ? +modelRow.queued : null,
        eta: modelRow && modelRow.eta != null && Number.isFinite(+modelRow.eta) ? +modelRow.eta : null
      };
      cache.set(key, { at: Date.now(), value });
      return value;
    } catch (error) {
      cache.set(key, { at: Date.now(), value: fallback });
      return fallback;
    }
  }
  function toPrompt(messages) {
    const list = Array.isArray(messages) ? messages : [];
    const lines = [];
    list.forEach((m) => {
      const role = String(m && m.role || "user").toLowerCase();
      let content = m && m.content;
      if (Array.isArray(content)) content = content.filter((p) => p && p.type === "text").map((p) => p.text || "").join("\n");
      content = String(content || "").trim();
      if (!content) return;
      const label = role === "system" ? "System" : (role === "assistant" || role === "ai" ? "Assistant" : "User");
      lines.push(label + ":\n" + content);
    });
    lines.push("Assistant:");
    return lines.join("\n\n");
  }
  async function generate(options) {
    const o = options || {};
    const model = String(o.model || "").trim();
    if (!model) throw new Error("AI Horde: не выбрана модель.");
    const signal = o.signal || null;
    const apiHeaders = headers(o.apiKey);
    const limits = o.limits || await getLimits(model);
    const requestedContext = Math.max(1024, +o.maxContextLength || limits.maxContextLength || 4096);
    const contextLength = Math.max(1024, Math.min(requestedContext, limits.maxContextLength || requestedContext));
    const requestedOutput = Math.max(1, +o.maxLength || 350);
    const maxLength = Math.max(1, Math.min(requestedOutput, limits.maxLength || requestedOutput, contextLength - 256));
    const prompt = toPrompt(o.messages);
    if (!prompt.trim()) throw new Error("AI Horde: пустой промпт.");
    let id = "";
    let cancelled = false;
    const cancelTask = () => {
      if (!id || cancelled) return;
      cancelled = true;
      fetch(API + "/generate/text/status/" + encodeURIComponent(id), {
        method: "DELETE",
        headers: apiHeaders
      }).catch(() => {});
    };
    if (signal) signal.addEventListener("abort", cancelTask, { once: true });
    try {
      const submitted = await jsonFetch(API + "/generate/text/async", {
        method: "POST",
        headers: apiHeaders,
        signal: signal || undefined,
        body: JSON.stringify({
          prompt,
          params: {
            n: 1,
            max_length: maxLength,
            max_context_length: contextLength,
            temperature: Math.min(2, Math.max(0, Number.isFinite(+o.temperature) ? +o.temperature : 0.8)),
            top_p: Math.min(1, Math.max(0, Number.isFinite(+o.topP) ? +o.topP : 0.95)),
            stop: Array.isArray(o.stop) ? o.stop : ["\nUser:", "\nПользователь:"]
          },
          trusted_workers: false,
          slow_workers: true,
          models: [model]
        })
      });
      id = String(submitted.id || "");
      if (!id) throw new Error("AI Horde не вернул ID задания.");
      showQueue("AI Horde: отправка запроса…");
      while (true) {
        await wait(POLL_MS, signal);
        const status = await jsonFetch(API + "/generate/text/status/" + encodeURIComponent(id), {
          headers: apiHeaders,
          signal: signal || undefined
        });
        if (status.done) {
          hideQueue();
          if (status.faulted) throw new Error("AI Horde: задание завершилось с ошибкой.");
          if (!Array.isArray(status.generations) || !status.generations.length) {
            throw new Error("AI Horde завершил задание, но не вернул текст.");
          }
          const result = String(status.generations[0].text || "").trim();
          if (!result) throw new Error("AI Horde вернул пустой ответ.");
          return result;
        }
        if (status.faulted) throw new Error("AI Horde: задание завершилось с ошибкой.");
        if (status.is_possible === false) throw new Error("AI Horde: сейчас нет воркеров, подходящих под модель и ограничения контекста.");
        showLiveStatus(status);
      }
    } catch (error) {
      if (signal && signal.aborted) {
        cancelTask();
        hideQueue();
        throw new DOMException("Generation cancelled", "AbortError");
      }
      hideQueue();
      if (error instanceof TypeError && /fetch/i.test(error.message || "")) {
        throw new Error("AI Horde: браузер не смог подключиться. Проверь CORS, соединение и доступность aihorde.net.");
      }
      throw error;
    } finally {
      if (signal) signal.removeEventListener("abort", cancelTask);
    }
  }

  root.DarkHorde = Object.freeze({ generate, getLimits, refreshLimits: (model) => getLimits(model, true) });
})(window);
