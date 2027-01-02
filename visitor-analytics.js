(() => {
  "use strict";
  const guard = fn => (...args) => {
    try { return fn(...args); } catch {}
  };

  guard(() => {
    const site = (document.currentScript.dataset.analyticsHost || "").toLowerCase().replace(/^www\./, "");
    if (!validHost(site) || !["https://" + site, "https://www." + site].includes(location.origin) ||
        window.__isightAnalytics) return;
    window.__isightAnalytics = true;

    const endpoint = "https://isight-site-analytics.mickey-1d7.workers.dev/collect";
    const concepts = new Set(["all-n-all-septic", "norcal-rolling", "cap-west-electric",
      "sandia-integrated-construction", "special-concrete"]);
    const prefix = "isight-first-touch";
    const memory = new Map();
    const managed = new Map();
    const tags = ["utm_source", "utm_medium", "utm_campaign"];
    const clicks = ["gclid", "fbclid"];
    const fieldKeys = ["referrer", ...tags, ...clicks, "landing_page", "page_url"];
    function scope() {
      const slug = site === "isightpr.com" && location.pathname.match(/^\/concepts\/([^/]+)/)?.[1];
      return concepts.has(slug) ? ":" + slug : "";
    }
    let key = "isight-visit" + scope();
    const timeout = 30 * 60 * 1000;
    const readSession = guard(() => JSON.parse(sessionStorage.getItem(key)));
    let session = readSession();
    let lastPath, lastCampaign;
    let initial = true;

    function allowed() {
      const dnt = flag => /^(1|yes|true)$/i.test(flag);
      if (navigator.globalPrivacyControl || dnt(navigator.doNotTrack) || dnt(window.doNotTrack) ||
          guard(() => localStorage.getItem("isight-analytics-preference") === "decline" ||
            localStorage.getItem("viper-analytics-preference") === "reject")()) {
        session = null;
        memory.clear();
        for (const suffix of site === "isightpr.com" ? ["", ...Array.from(concepts, s => ":" + s)] : [""]) {
          guard(() => sessionStorage.removeItem("isight-visit" + suffix))();
          guard(() => localStorage.removeItem(prefix + suffix))();
        }
        for (const fields of managed.values()) for (const input of fields) input.value = "";
        return false;
      }
      return true;
    }

    const sources = new Map();
    function aliases(host, ...names) {
      for (const name of [host, ...names]) sources.set(name, host);
    }
    aliases("chatgpt.com", "chat.openai.com", "chatgpt", "openai");
    aliases("perplexity.ai", "perplexity", "www.perplexity.ai");
    aliases("gemini.google.com", "gemini", "bard.google.com");
    aliases("copilot.microsoft.com", "copilot", "copilot.com", "m365.cloud.microsoft", "copilot.cloud.microsoft");
    aliases("claude.ai", "claude");
    for (const name of ["google_ai_overview", "google_ai_mode", "google-ai", "google_ai"])
      sources.set(name, "google-ai-overview.local");

    function validHost(host) {
      return host.length <= 253 && /^[a-z]{2,63}$/.test(host.split(".").pop()) &&
        host.includes(".") && host.split(".").every(label =>
          /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
    }

    function externalHost() {
      if (!document.referrer) return "";
      const url = new URL(document.referrer);
      const host = url.hostname.toLowerCase().replace(/\.$/, "");
      const app = ["com.google.android.googlequicksearchbox", "com.openai.chatgpt"].includes(host);
      if (url.protocol === "android-app:") return app ? host : "";
      if (!["http:", "https:"].includes(url.protocol) || app || !validHost(host) ||
          host === "google-ai-overview.local" || host === site || host.endsWith("." + site)) return "";
      return host;
    }

    function arrival() {
      const source = new URLSearchParams(location.search).get("utm_source");
      const ai = source && sources.get(source.trim().toLowerCase());
      if (ai) return ai;
      return externalHost();
    }

    function campaign(anonymous) {
      const params = new URLSearchParams(location.search);
      const fields = {};
      for (const name of [...tags, ...clicks]) {
        const value = params.get(name)?.trim();
        if (value) fields[name] = anonymous && clicks.includes(name) ? true :
          value.replace(/[\x00-\x1f\x7f]/g, "").slice(0, anonymous ? 128 : 2000);
      }
      return fields;
    }

    function touch() {
      if (!allowed()) return;
      const id = prefix + scope();
      if (!memory.has(id)) {
        let first = guard(() => JSON.parse(localStorage.getItem(id)))();
        if (!first?.landing_page || !fieldKeys.slice(0, -1).every(k => typeof first[k] === "string")) {
          first = {landing_page: location.href, referrer: guard(externalHost)() ? document.referrer : "",
            utm_source: "", utm_medium: "", utm_campaign: "", gclid: "", fbclid: "", ...campaign(false)};
          guard(() => localStorage.setItem(id, JSON.stringify(first)))();
        }
        memory.set(id, first);
      }
      return memory.get(id);
    }

    function deliver(body) {
      const blob = new Blob([body], {type: "text/plain"});
      if (blob.size > 4096) return;
      // Beacon inherits the page's referrer policy. Avoid policies that send full URLs.
      if (!["unsafe-url", "no-referrer-when-downgrade"].includes(document.referrerPolicy) &&
          guard(() => navigator.sendBeacon(endpoint, blob))()) return;
      fetch(endpoint, {
        method: "POST", body: blob, keepalive: true, credentials: "omit", referrerPolicy: "origin",
      }).catch(() => {});
    }

    const send = guard((event, current = {}) => {
      if (!allowed()) return;
      const path = location.pathname;
      if (path.length > 512 || /[@\x00-\x1f\x7f]|(?:\d[ ().+-]*){7}/.test(decodeURIComponent(path))) return;
      const now = Date.now();
      const active = session && Number.isFinite(session.last) && now >= session.last &&
        now - session.last < timeout && typeof session.referrer === "string" &&
        (!session.referrer || validHost(session.referrer));
      const navigation = initial && guard(() => performance.getEntriesByType("navigation")[0].type)();
      const arriving = initial && !(active && ["reload", "back_forward"].includes(navigation));
      const incoming = arriving ? guard(arrival)() || "" : "";
      if (initial && active && !arriving) current = {};
      const changed = Object.keys(current).length && JSON.stringify(current) !== JSON.stringify(session?.campaign);
      const fresh = !active || !!changed || (!!incoming && incoming !== session.referrer);
      const test = new URLSearchParams(location.search).get("analytics_test") === "1" ||
        (!fresh && session.test === true);
      session = {referrer: fresh ? incoming : session.referrer, campaign: fresh ? current : session.campaign, last: now, test};
      guard(() => sessionStorage.setItem(key, JSON.stringify(session)))();
      const payload = {...session.campaign, event, path, referrer: session.referrer, visit: event === "page_view" && fresh};
      if (session.test) payload.test = true;
      deliver(JSON.stringify(payload));
    });

    const page = guard(() => {
      if (key !== "isight-visit" + scope()) {
        key = "isight-visit" + scope();
        session = readSession();
        initial = true;
      }
      guard(touch)();
      guard(scan)();
      const current = campaign(true);
      const signature = JSON.stringify(current);
      const changed = signature !== lastCampaign && Object.keys(current).length;
      lastCampaign = signature;
      if (location.pathname === lastPath && !changed) return;
      lastPath = location.pathname;
      send("page_view", current);
      initial = false;
    });

    const link = guard(e => {
      if (e.type === "auxclick" && e.button !== 1) return;
      const anchor = e.target.closest("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href").trim();
      if (/^tel:/i.test(href)) send("phone_click");
      else if (/^sms:/i.test(href)) send("sms_click");
      else if (/^mailto:/i.test(href)) send("email_click");
      else if (site === "psdivamade.com" &&
          new URL(href, document.baseURI).href ===
          "https://shop.psdivamade.com/#5b31caae-e981-4cdf-86f6-cf438903155b")
        send("contact_link_click");
    });

    const leadUrl = "https://isight-lead-capture.mickey-1d7.workers.dev/lead";
    const targetsLead = guard(input => {
      const url = new URL(input?.url || input, document.baseURI);
      return url.origin + url.pathname === leadUrl;
    });
    const enrich = guard(body => {
      if (typeof body !== "string") return;
      const data = JSON.parse(body);
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      const attribution = touch();
      if (attribution) return JSON.stringify({...data, attribution, pageUrl: location.href});
    });

    guard(() => {
      const original = window.fetch;
      if (!original) return;
      window.fetch = function (...args) {
        const [input, init] = args;
        const send = () => Reflect.apply(original, this, args);
        if (!targetsLead(input)) return send();
        const update = guard(text => {
          const body = enrich(text);
          if (body) args[1] = {...init, body};
        });
        if (init?.body != null) update(init.body);
        else {
          const reading = guard(() => input.body && input.clone().text())();
          // Only body reading can fall back. Never retry a rejected network request.
          if (reading) return reading.then(update, () => {}).then(send);
        }
        return send();
      };
    })();

    guard(() => {
      const proto = XMLHttpRequest.prototype;
      const {open, send} = proto;
      const leads = new WeakSet();
      proto.open = function (...args) {
        const result = Reflect.apply(open, this, args);
        if (targetsLead(args[1])) leads.add(this);
        else leads.delete(this);
        return result;
      };
      proto.send = function (...args) {
        if (leads.has(this)) args[0] = enrich(args[0]) || args[0];
        return Reflect.apply(send, this, args);
      };
    })();

    guard(() => {
      const original = navigator.sendBeacon;
      if (!original) return;
      navigator.sendBeacon = function (...args) {
        if (targetsLead(args[0])) args[1] = enrich(args[1]) || args[1];
        return Reflect.apply(original, this, args);
      };
    })();

    const existingFields = fieldKeys.map(k => 'input[name="isight_' + k + '"]').join(",");
    function leadForm(form) {
      const label = ["id", "class", "name", "aria-label", "action", "role"]
        .map(attr => form.getAttribute(attr) || "").join(" ");
      if (/search|newsletter|subscribe|mailing.list|cart|checkout/i.test(label) ||
          form.querySelector('[name="form_type"][value="customer"],[name="contact[tags]"][value*="newsletter" i]') ||
          form.closest('[role="search"], search') || form.querySelector('input[type="search"]')) return;
      if (!/contact|inquir|quote|estimate|booking|request|lead/i.test(label) &&
          !form.querySelector(existingFields) &&
          !form.querySelector('textarea,input[type="tel"],[name*="message" i]') &&
          !(form.querySelector('input[type="email"]') && form.querySelector('input[name*="name" i]'))) return;
      return true;
    }

    let serial = 0;
    const generated = new WeakSet();
    function populate(form) {
      const first = touch();
      if (!first) return;
      const previous = managed.get(form) || [];
      const fields = [];
      managed.set(form, fields);
      for (const key of fieldKeys) {
        const name = "isight_" + key;
        let input = form.querySelector('input[name="' + name + '"]') || form.elements.namedItem(name);
        if (!input) {
          if (!form.id) {
            let id;
            do { id = "isight-form-" + ++serial; } while (document.getElementById(id));
            form.id = id;
          }
          // Keep generated children outside hydrated form trees.
          input = document.createElement("input");
          input.type = "hidden";
          input.name = name;
          input.setAttribute("form", form.id);
          generated.add(input);
          document.body.appendChild(input);
        }
        input.value = key === "page_url" ? location.href : first[key] || "";
        fields.push(input);
      }
      for (const input of previous) if (generated.has(input) && !fields.includes(input)) input.remove();
    }

    function scan() {
      const forms = new Set(Array.from(document.querySelectorAll("form")).filter(leadForm));
      for (const [form, fields] of managed) {
        if (forms.has(form)) continue;
        for (const input of fields) if (generated.has(input)) input.remove();
        managed.delete(form);
      }
      for (const form of forms) guard(populate)(form);
    }

    guard(() => {
      new MutationObserver(guard(records => {
        if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node =>
          !generated.has(node) && (node.matches?.("form,input,textarea,select") ||
            node.querySelector?.("form,input,textarea,select"))))) scan();
      })).observe(document.documentElement, {childList: true, subtree: true});
    })();

    const submit = guard(e => {
      const form = e.target;
      if (site === "bigdogelectrical.com" && form.elements?.namedItem("_honey")?.value) return;
      if (!leadForm(form)) return;
      guard(populate)(form);
      const value = name => form.elements.namedItem(name)?.value.trim() || "";
      const validEmail = email => site === "unitedsurfacespro.com"
        ? /^[^\s@.]+(?:\.[^\s@.]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(email)
        : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (site === "djjohnpiazza.com" && form.matches("form.djp-form")) {
        if (!value("names") || !validEmail(value("email")) || !value("phone") || !value("date")) return;
      } else if (site === "sagecrafthandyman.com" && form.matches("form.sagecraft-request-form")) {
        const phone = value("phone");
        const email = value("email");
        if (!value("name") || (!phone && !email) || !value("city") || !value("service") || !value("details")) return;
        if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, "")))) return;
        if (email && !validEmail(email)) return;
      } else if (site === "unitedsurfacespro.com" && form.closest("#free-quote")) {
        const phone = value("phone");
        const location = value("location");
        const email = value("email");
        if (!value("name") || !/^[\d\s().+-]+$/.test(phone) || !/^1?\d{10}$/.test(phone.replace(/\D/g, ""))) return;
        if (!/\p{L}/u.test(location) && !/^\d{5}(-\d{4})?$/.test(location)) return;
        if (email && !validEmail(email)) return;
      } else if (site === "djjohnpiazza.com" && form.noValidate &&
          Array.from(form.elements).some(field =>
            field.required && field.willValidate && !field.validity.valid)) return;
      send("form_submit");
    });

    window.addEventListener("storage", guard(allowed));
    document.addEventListener("click", guard(e => {
      setTimeout(guard(allowed), 0);
      link(e);
    }), true);
    document.addEventListener("auxclick", link, true);
    document.addEventListener("submit", submit, true);
    window.addEventListener("popstate", page);
    for (const method of ["pushState", "replaceState"]) {
      guard(() => {
        const original = history[method];
        history[method] = function (...args) {
          const result = Reflect.apply(original, this, args);
          page();
          return result;
        };
      })();
    }
    page();
  })();
})();
