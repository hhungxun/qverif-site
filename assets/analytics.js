/* QVerif Privacy-First Traffic & Conversion Analytics
 *
 * Tracks pageviews, UTM outreach attribution, and high-intent buyer events:
 *   - demo_play / demo_complete
 *   - wigner_preset_click
 *   - solutions_nav_click
 *   - comparison_tab_click (e.g. QuTiP 5.3.1 #3024)
 *   - checkout_modal_open (plan)
 *   - stripe_checkout_click ($1,500 Founding Beta Pilot)
 *   - checkout_email_draft_open (email draft, not a sent request)
 *   - case_study_click / quickstart_click / defect_check_click / evaluation_request_click
 *   - contact_email_click / report_export_click
 *
 * Zero cookies, zero PII. Paste your free Umami Cloud Website ID (recommended for
 * custom event funnels) and/or Cloudflare Web Analytics token below.
 */
(function () {
  var CFG = window.QVERIF_ANALYTICS || {
    // 1. Recommended (Free, cookieless, full custom-event funnels): https://cloud.umami.is
    umamiWebsiteId: "08e7dc00-1bf9-458b-9bc7-cf6a46f9acc4",
    umamiSrc: "https://cloud.umami.is/script.js",
    // 2. Optional (Free Cloudflare Web Analytics): https://dash.cloudflare.com -> Web Analytics
    cfBeaconToken: "",
    // 3. Optional (Plausible): e.g. "hhungxun.my"
    plausibleDomain: ""
  };

  function injectScript(src, attrs) {
    var s = document.createElement("script");
    s.defer = true;
    s.src = src;
    Object.keys(attrs || {}).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    document.head.appendChild(s);
  }

  if (CFG.umamiWebsiteId) {
    injectScript(CFG.umamiSrc || "https://cloud.umami.is/script.js", {
      "data-website-id": CFG.umamiWebsiteId
    });
  }
  if (CFG.cfBeaconToken) {
    injectScript("https://static.cloudflareinsights.com/beacon.min.js", {
      "data-cf-beacon": JSON.stringify({ token: CFG.cfBeaconToken })
    });
  }
  if (CFG.plausibleDomain) {
    injectScript("https://plausible.io/js/script.tagged-events.js", {
      "data-domain": CFG.plausibleDomain
    });
  }

  // Capture UTM parameters from outreach emails / X / Show HN / Discord
  var utm = {};
  try {
    var params = new URLSearchParams(window.location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(function (k) {
      var v = params.get(k);
      if (v) utm[k] = v;
    });
    if (Object.keys(utm).length) {
      sessionStorage.setItem("qverif_utm", JSON.stringify(utm));
    } else {
      var saved = sessionStorage.getItem("qverif_utm");
      if (saved) utm = JSON.parse(saved);
    }
  } catch (_) {}

  // Only public campaign slugs go into Stripe and outgoing email drafts.
  var campaignParts = [utm.utm_source, utm.utm_campaign, utm.utm_content].filter(function (value) {
    return typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
  });
  window.qverifCampaignRef = campaignParts.join("--");

  window.__qverifEvents = window.__qverifEvents || [];

  function track(eventName, props) {
    var payload = Object.assign({ page: window.location.pathname }, utm, props || {});
    window.__qverifEvents.push({ event: eventName, props: payload, ts: Date.now() });
    try {
      if (window.umami && typeof window.umami.track === "function") {
        window.umami.track(eventName, payload);
      }
      if (typeof window.plausible === "function") {
        window.plausible(eventName, { props: payload });
      }
    } catch (_) {}
  }
  window.qverifTrack = track;

  // Bind high-intent UI interactions once DOM is ready
  function bindEvents() {
    // 1. Homepage demo engagement
    var vid = document.getElementById("demoVideo");
    if (vid) {
      var played = false;
      var completed = false;
      vid.addEventListener("play", function () {
        if (!played) { played = true; track("demo_play"); }
      });
      vid.addEventListener("timeupdate", function () {
        if (!completed && vid.duration && vid.currentTime >= vid.duration * 0.85) {
          completed = true;
          track("demo_complete");
        }
      });
    }

    // 2. 3D Wigner preset clicks
    document.querySelectorAll("#pills3d button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        track("wigner_preset_click", { preset: btn.textContent.trim() });
      });
    });

    // 3. Solutions dropdown & persona navigation
    document.querySelectorAll(".nav-drop-item, .sol-link-card").forEach(function (a) {
      a.addEventListener("click", function () {
        track("solutions_nav_click", { target: a.getAttribute("href") || "" });
      });
    });

    // 4. Before/After comparison tabs (e.g. QuTiP 5.3.1 #3024)
    document.querySelectorAll("[data-tabs] [role='tab']").forEach(function (tab) {
      tab.addEventListener("click", function () {
        track("comparison_tab_click", { panel: tab.getAttribute("data-panel") || tab.textContent.trim() });
      });
    });

    // 5. Pricing and payment handoffs
    document.querySelectorAll("[data-plan]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        track("checkout_modal_open", { plan: btn.getAttribute("data-plan") || "" });
      });
    });
    var proceed = document.getElementById("mProceedBtn");
    if (proceed) {
      proceed.addEventListener("click", function () {
        var planEl = document.getElementById("mPlan");
        var activeMethod = document.querySelector("#mPayMethods .m-method.active");
        var plan = planEl ? planEl.value : "";
        var method = plan === "founding-pilot" && activeMethod ? activeMethod.getAttribute("data-method") : "email";
        if (plan === "founding-pilot" && method === "card") {
          track("stripe_checkout_click", { plan: plan, amount_usd: 1500 });
        } else {
          track("checkout_email_draft_open", { plan: plan, method: method });
        }
      });
    }

    document.querySelectorAll("a[data-stripe-plan]").forEach(function (link) {
      if (window.qverifCampaignRef) {
        var url = new URL(link.href);
        url.searchParams.set("client_reference_id", window.qverifCampaignRef);
        link.href = url.toString();
      }
      link.addEventListener("click", function () {
        var plan = link.dataset.stripePlan;
        track("stripe_checkout_click", { plan: plan, amount_usd: plan === "pro-yearly" ? 390 : 39 });
      });
    });

    // Technical evaluation funnel
    document.querySelectorAll("a[data-qverif-event]").forEach(function (link) {
      if (link.protocol === "mailto:" && link.dataset.qverifEvent === "evaluation_request_click" && window.qverifCampaignRef) {
        var url = new URL(link.href);
        var body = url.searchParams.get("body") || "";
        var subject = url.searchParams.get("subject") || "";
        // Encode spaces as %20 for mail clients that do not decode "+" in mailto fields.
        link.href = "mailto:" + url.pathname + "?subject=" + encodeURIComponent(subject) +
          "&body=" + encodeURIComponent(body + "\n\nCampaign reference: " + window.qverifCampaignRef);
      }
      link.addEventListener("click", function () {
        track(link.dataset.qverifEvent, {
          placement: link.dataset.qverifPlacement,
          target: link.protocol === "mailto:" ? "email" : link.pathname + link.hash
        });
      });
    });

    // 6. Mailto & report exports
    document.querySelectorAll("a[href^='mailto:']").forEach(function (a) {
      if (a.hasAttribute("data-qverif-event")) return;
      a.addEventListener("click", function () {
        track("contact_email_click", { label: a.textContent.trim().slice(0, 48) });
      });
    });
    var csvBtn = document.getElementById("exportCsvBtn");
    if (csvBtn) {
      csvBtn.addEventListener("click", function () { track("report_export_click", { format: "csv" }); });
    }
    document.querySelectorAll("a[download]:not([data-qverif-event])").forEach(function (a) {
      a.addEventListener("click", function () { track("report_export_click", { format: "json" }); });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindEvents);
  } else {
    bindEvents();
  }
})();
