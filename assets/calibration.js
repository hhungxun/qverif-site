(() => {
  const data = window.QVERIF_TELEMETRY;
  if (!data || !document.getElementById('tab-calibration')) return;

  const tomo = data.environments.find(e => e.id === 'adaptive-gaussian-tomography');
  const liveRuns = (data.live_openrouter_runs || []);
  const liveTomoRuns = liveRuns
    .filter(r => (r.env === 'adaptive-gaussian' || !r.env) && r.tier === 'medium' && r.total >= 3)
    .sort((a, b) => b.pass_pct - a.pass_pct);

  const prettyModel = id => id
    .replace(/^anthropic\//, '')
    .replace(/^openai\//, '')
    .replace(/^google\//, '')
    .replace(/^deepseek\//, '')
    .replace(/^meta-llama\//, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());

  // Helper: Wilson 95% binomial confidence interval (Epoch AI / Scale SEAL standard)
  function wilson95(k, n) {
    if (!n) return [0, 0];
    const z = 1.96, p = k / n, z2 = z * z;
    const denom = 1 + z2 / n;
    const center = (p + z2 / (2 * n)) / denom;
    const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
    return [Math.max(0, (center - half) * 100), Math.min(100, (center + half) * 100)];
  }

  // ===== CHART 01: INTERACTIVE LEADERBOARD WITH WILSON 95% CI =====
  const med = tomo.tiers.find(t => t.tier === 'medium');
  const qw = data.environments.find(e => e.id === 'ctqw-hidden-graph-id');
  const liveCatRuns = liveRuns.filter(r => r.env === 'weyl-wigner').sort((a, b) => b.pass_pct - a.pass_pct);
  const liveQecRuns = liveRuns.filter(r => r.env === 'stabilizer-qec').sort((a, b) => b.pass_pct - a.pass_pct);
  const totalEpCount = liveRuns.reduce((s, r) => s + r.total, 0);
  const acct = data.live_eval_accounting;
  document.getElementById('liveTag').textContent = `Exploratory Recorded Runs · ${totalEpCount} Scored Episodes`;
  if (acct) {
    document.getElementById('accountingBanner').innerHTML =
      `<strong>Transparency Disclosure (n=6 exploratory runs):</strong> ` +
      `${acct.total_non_mock_episodes} non-mock episodes recorded on disk · ` +
      `${acct.excluded_chat_error_episodes} excluded (>50% upstream API/token-cap errors) · ` +
      `${acct.scored_displayed_episodes} scored below · ` +
      `Of ${acct.tool_enabled_episodes} tool-enabled episodes, models actually executed Python in <strong>${acct.python_executed_episodes}</strong>.`;
  }

  function markSelected(buttons, selected) {
    for (const button of buttons) {
      const active = button === selected;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active);
    }
  }

  // Canvas marks have equivalent buttons for touch, keyboard and overlapping points.
  function inspector(canvas, options, detail, hitTest) {
    let marks = [];
    let selected = 0;
    let displayed = '';
    function select(index) {
      if (marks[index] == null || (selected === index && displayed === marks[index].html)) return;
      selected = index;
      markSelected(options.children, options.children[index]);
      displayed = marks[index].html;
      detail.innerHTML = displayed;
    }
    function inspectPointer(event) {
      const rect = canvas.getBoundingClientRect();
      const index = hitTest(marks, event.clientX - rect.left, event.clientY - rect.top);
      if (index >= 0) select(index);
    }
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse') inspectPointer(event);
    });
    canvas.addEventListener('click', inspectPointer);
    return function update(nextMarks) {
      const priorLabels = marks.map(mark => mark.label).join('|');
      marks = nextMarks;
      if (priorLabels !== marks.map(mark => mark.label).join('|')) {
        options.replaceChildren(...marks.map((mark, index) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = mark.label;
          button.setAttribute('aria-pressed', 'false');
          button.addEventListener('click', () => select(index));
          return button;
        }));
        selected = Math.min(selected, Math.max(0, marks.length - 1));
        markSelected(options.children, options.children[selected]);
        displayed = marks[selected]?.html || 'No recorded data for this view.';
        detail.innerHTML = displayed;
      }
      select(selected);
    };
  }

  const barFilterPills = [...document.querySelectorAll('#barFilterPills .mini-pill')];
  const barsEl = document.getElementById('modelBars');
  const barInspector = document.getElementById('barInspector');

  function makeLiveRow(r) {
    const [lo, hi] = wilson95(r.passed, r.total);
    const topFail = Object.entries(r.failure_categories || {})
      .filter(([k]) => k !== 'passed')
      .sort((a, b) => b[1] - a[1])[0];
    const failTxt = topFail ? `${topFail[0].replace(/_/g, ' ')} (${topFail[1]})` : 'none';
    const modeTag = r.mode === 'python-tool' ? '+ Python' : 'no-tools';
    const envLbl = r.env === 'weyl-wigner' ? 'Cat' : (r.env === 'stabilizer-qec' ? 'QEC' : 'Lab');
    return {
      name: prettyModel(r.model),
      sub: `${envLbl} · ${modeTag} · ${r.passed}/${r.total}`,
      pct: r.pass_pct,
      ci: [lo, hi],
      color: r.pass_pct > 0 ? '#18181b' : '#d9381e',
      note: `95% CI [${lo.toFixed(0)}%, ${hi.toFixed(0)}%] · Mean score ${r.mean_fidelity.toFixed(3)} · top failure: ${failTxt}`,
      detail: `${r.model} (${r.env}, ${r.mode}): ${r.passed}/${r.total} passed (${r.pass_pct.toFixed(1)}%, 95% Wilson CI ${lo.toFixed(0)}–${hi.toFixed(0)}%) · Mean score=${r.mean_fidelity.toFixed(3)} · Avg Python=${r.mean_python_calls.toFixed(1)} · Avg Tokens=${Math.round(r.mean_tokens || 0)} · Main failure: ${failTxt}`,
    };
  }

  function renderLeaderboard(filterKey) {
    markSelected(barFilterPills, barFilterPills.find(b => b.dataset.filter === filterKey));
    let rows = [];
    if (filterKey === 'tomo') {
      const [uLo, uHi] = wilson95(med.uniform_pass, med.episodes);
      const [aLo, aHi] = wilson95(med.adaptive_pass, med.episodes);
      rows = [
        ...liveTomoRuns.map(makeLiveRow),
        {
          name: 'Naive Uniform Probing', sub: `240 shots · n=${med.episodes}`, pct: med.uniform_pass_pct, ci: [uLo, uHi],
          color: '#b45309', note: `${med.uniform_pass}/${med.episodes} passed (95% CI [${uLo.toFixed(0)}%, ${uHi.toFixed(0)}%]) — equal blind shots`,
          detail: `Uniform baseline: ${med.uniform_pass}/${med.episodes} (${med.uniform_pass_pct.toFixed(1)}%, Mean F=${med.uniform_mean_f}) — fixed angles waste shots on wide noise directions.`,
        },
        {
          name: 'Adaptive 2-Stage Physics', sub: `240 shots · n=${med.episodes}`, pct: med.adaptive_pass_pct, ci: [aLo, aHi],
          color: '#0f766e', note: `${med.adaptive_pass}/${med.episodes} passed (95% CI [${aLo.toFixed(0)}%, ${aHi.toFixed(0)}%]) — +${(med.adaptive_pass_pct - med.uniform_pass_pct).toFixed(1)} pp lift`,
          detail: `Adaptive 2-stage baseline: ${med.adaptive_pass}/${med.episodes} (${med.adaptive_pass_pct.toFixed(1)}%, Mean F=${med.adaptive_mean_f}) — detects squeezed axis mid-run and concentrates remaining shots.`,
        },
      ];
    } else if (filterKey === 'cat') {
      rows = [
        ...liveCatRuns.map(makeLiveRow),
        {
          name: 'Constant-Guess Baseline', sub: 'sealed · n=40', pct: 0.0, ci: [0, 8.8],
          color: '#71717a', note: '0/40 passed — zero shortcut leakage on non-Gaussian Wigner negativity',
          detail: 'Constant-guess baseline (W=0, purity=0.5): 0/40 passed (0.0%). Grader p99 = 0.10 ms.',
        },
        {
          name: 'Analytical Cat Oracle', sub: 'sealed · n=40', pct: 100.0, ci: [91.2, 100],
          color: '#0f766e', note: '40/40 passed — cross-verified to 1.3e-15 against 45-dim Fock Kraus simulation',
          detail: 'Exact analytical non-Gaussian cat oracle: 40/40 passed (100%), max error vs independent Fock space = 1.33e-15.',
        },
      ];
    } else if (filterKey === 'qec') {
      rows = [
        ...liveQecRuns.map(makeLiveRow),
        {
          name: 'Constant Identity Guess', sub: 'sealed · n=40', pct: 0.0, ci: [0, 8.8],
          color: '#71717a', note: '0/40 passed — exact F_2 syndrome + minimum-weight recovery + logical coset',
          detail: 'Constant zero-syndrome guess: 0/40 passed (0.0%). Grader p99 = 0.09 ms.',
        },
        {
          name: 'Exact F_2 Algebraic Oracle', sub: 'sealed · n=40', pct: 100.0, ci: [91.2, 100],
          color: '#0f766e', note: '40/40 passed — independently verified against 2^n x 2^n Pauli matrices',
          detail: 'Clifford-scrambled [[5,1,3]], [[7,1,3]], [[9,1,3]] QEC oracle: 40/40 passed (100%), zero float ambiguity.',
        },
      ];
    } else {
      rows = [
        {
          name: 'GPT-6.2 Sol & DeepSeek V4.1', sub: 'convention trap · 0/6', pct: 0.0, ci: [0, 39],
          color: '#d9381e', note: '0/6 passed — dropped ℏ/2 normalization and returned nats instead of ebits',
          detail: 'Recorded 2-model convention autopsy: 0/6 passed across seeds 70001–70003 due to ln vs log2 and unphysical ν < 1.',
        },
        ...liveRuns.slice().sort((a, b) => b.pass_pct - a.pass_pct).map(makeLiveRow),
      ];
    }

    barsEl.innerHTML = rows.map((b, i) => `
      <button type="button" class="bar-row${i === 0 ? ' selected' : ''}" aria-pressed="${i === 0}" data-idx="${i}">
        <span class="bar-top">
          <span class="bar-name">${b.name}<small>${b.sub}</small></span>
          <span class="bar-val" style="color:${b.color};">${b.pct.toFixed(1)}%</span>
        </span>
        <span class="bar-track">
          <span class="bar-fill" style="width:${Math.max(b.pct, 1.8)}%; background:${b.color};"></span>
          <span class="bar-ci" style="left:${b.ci[0].toFixed(1)}%; width:${Math.max(1.2, b.ci[1] - b.ci[0]).toFixed(1)}%;" title="95% Wilson CI [${b.ci[0].toFixed(0)}%, ${b.ci[1].toFixed(0)}%]"></span>
        </span>
        <span class="bar-note">${b.note}</span>
      </button>
    `).join('');

    if (rows.length) barInspector.textContent = rows[0].detail;
    [...barsEl.children].forEach(el => {
      el.onclick = () => {
        for (const row of barsEl.children) row.classList.toggle('selected', row === el);
        markSelected(barsEl.children, el);
        barInspector.textContent = rows[Number(el.dataset.idx)].detail;
      };
    });
  }
  barFilterPills.forEach(b => { b.onclick = () => renderLeaderboard(b.dataset.filter); });
  renderLeaderboard('tomo');

  // ===== CHART 02: INTERACTIVE DIFFICULTY SCALING WITH HOVER TOOLTIP =====
  let activeTierEnv = 'tomo';

  const tierCanvas = document.getElementById('tierCanvas');
  const tierTip = document.getElementById('tierTip');
  const tierEnvPills = [...document.querySelectorAll('#tierEnvPills .mini-pill')];

  function roundTopRect(c, x, y, w, h, r) {
    if (h <= 0.5) return;
    const rad = Math.min(r, w / 2, h);
    c.beginPath();
    c.moveTo(x, y + h);
    c.lineTo(x, y + rad);
    c.quadraticCurveTo(x, y, x + rad, y);
    c.lineTo(x + w - rad, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rad);
    c.lineTo(x + w, y + h);
    c.closePath();
    c.fill();
  }

  function drawTierChart() {
    const w = tierCanvas.clientWidth, h = tierCanvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w || !h) return;
    tierCanvas.width = w * dpr; tierCanvas.height = h * dpr;
    const c = tierCanvas.getContext('2d');
    c.scale(dpr, dpr);

    const padL = 40, padR = 16, padT = 26, padB = 38;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const tiersToInspect = [];

    c.font = '500 11px "Inter", system-ui, sans-serif';
    for (let pct = 0; pct <= 100; pct += 25) {
      const y = Math.round(padT + plotH * (1 - pct / 100)) + 0.5;
      c.save();
      if (pct > 0) c.setLineDash([3, 4]);
      c.strokeStyle = pct === 0 ? 'rgba(24,24,27,0.22)' : 'rgba(24,24,27,0.08)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(padL, y); c.lineTo(w - padR, y); c.stroke();
      c.restore();
      c.fillStyle = '#71717a';
      c.textAlign = 'right';
      c.fillText(`${pct}%`, padL - 8, y + 3.5);
    }
    c.textAlign = 'left';

    const isTomo = activeTierEnv === 'tomo' || !qw;
    const tiers = isTomo ? tomo.tiers : qw.tiers;
    const groupW = plotW / tiers.length;
    const barW = Math.min(38, groupW * 0.25);
    const gap = 10;

    tiers.forEach((t, idx) => {
      const cx = padL + groupW * (idx + 0.5);
      const naivePct = isTomo ? t.uniform_pass_pct : t.naive_long_pass_pct;
      const smartPct = isTomo ? t.adaptive_pass_pct : t.short_time_pass_pct;
      const lift = Math.round(smartPct - naivePct);
      const hUnif = plotH * (naivePct / 100);
      const hAdap = plotH * (smartPct / 100);

      const xUnif = cx - barW - gap / 2;
      const xAdap = cx + gap / 2;

      c.fillStyle = '#d9381e';
      roundTopRect(c, xUnif, padT + plotH - hUnif, barW, hUnif, 5);
      c.font = '600 11.5px "Inter", system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(`${Math.round(naivePct)}%`, xUnif + barW / 2, padT + plotH - hUnif - 7);

      c.fillStyle = '#0f766e';
      roundTopRect(c, xAdap, padT + plotH - hAdap, barW, hAdap, 5);
      c.fillText(`${Math.round(smartPct)}%`, xAdap + barW / 2, padT + plotH - hAdap - 7);

      // Clean lift pill centered above the higher bar
      if (lift > 0) {
        const pillTxt = `+${lift} pp`;
        c.font = '600 10.5px ui-monospace, monospace';
        const tw = c.measureText(pillTxt).width + 12;
        const py = Math.max(4, padT + plotH - Math.max(hUnif, hAdap) - 34);
        c.fillStyle = 'rgba(15, 118, 110, 0.10)';
        c.beginPath();
        c.roundRect(cx - tw / 2, py, tw, 18, 9);
        c.fill();
        c.fillStyle = '#0f766e';
        c.fillText(pillTxt, cx, py + 12.5);
      }

      tiersToInspect.push({
        label: t.tier.charAt(0).toUpperCase() + t.tier.slice(1),
        x1: padL + groupW * idx, x2: padL + groupW * (idx + 1),
        html: isTomo
          ? `<strong>${t.tier.toUpperCase()} TIER</strong><br>Budget: ${t.shots} shots · η=${t.efficiency}<br>Adaptive: ${t.adaptive_pass}/${t.episodes} (${t.adaptive_pass_pct}%, F=${t.adaptive_mean_f})<br>Uniform: ${t.uniform_pass}/${t.episodes} (${t.uniform_pass_pct}%, F=${t.uniform_mean_f})<br>Lift: <strong>+${(smartPct - naivePct).toFixed(1)} pp</strong>`
          : `<strong>${t.tier.toUpperCase()} TIER (SEALED)</strong><br>Graph: ${t.vertices} vertices · ${t.shots} shots<br>Short-Time: ${t.short_time_pass}/${t.episodes} (${t.short_time_pass_pct}%, F1=${t.short_time_f1})<br>Long-Time: ${t.naive_long_pass}/${t.episodes} (${t.naive_long_pass_pct}%, F1=${t.naive_long_f1})<br>Lift: <strong>+${(smartPct - naivePct).toFixed(1)} pp</strong>`,
      });

      c.fillStyle = '#3f3f46';
      c.font = '600 12px "Inter", system-ui, sans-serif';
      const lbl = t.tier.charAt(0).toUpperCase() + t.tier.slice(1);
      c.fillText(lbl, cx, h - 13);
      c.textAlign = 'left';
    });
    updateTierInspector(tiersToInspect);
  }

  tierEnvPills.forEach(b => {
    b.onclick = () => {
      activeTierEnv = b.dataset.env;
      markSelected(tierEnvPills, b);
      document.getElementById('tierChartTitle').textContent =
        activeTierEnv === 'tomo' ? 'Adaptive strategy vs. blind probing' : 'Short-time scattering vs. long-time mixing';
      drawTierChart();
    };
  });
  const updateTierInspector = inspector(
    tierCanvas, document.getElementById('tierOptions'), tierTip,
    (marks, x, y) => y < 0 || y > tierCanvas.clientHeight ? -1 : marks.findIndex(mark => x >= mark.x1 && x <= mark.x2),
  );

  // ===== CHART 03: INTERACTIVE FAILURE AUTOPSY DONUT =====
  const catMeta = {
    passed: { label: 'Passed Physical Verification', color: '#0f766e' },
    low_fidelity: { label: 'Low State Accuracy (F < 0.93)', color: '#f59e0b' },
    json_parse_failure: { label: 'Broke JSON / Output Format', color: '#d9381e' },
    convention_or_math: { label: 'Math / Unit Convention Error', color: '#991b1b' },
    under_sampled: { label: 'Stopped Early (0 Shots Used)', color: '#7c3aed' },
    other: { label: 'Other Policy Error', color: '#71717a' },
  };
  const catTotals = {};
  const catByModel = {};
  let totalLiveEps = 0;
  liveRuns.forEach(r => {
    Object.entries(r.failure_categories || {}).forEach(([k, v]) => {
      const key = catMeta[k] ? k : 'other';
      catTotals[key] = (catTotals[key] || 0) + v;
      totalLiveEps += v;
      catByModel[key] = catByModel[key] || [];
          const environment = r.env === 'weyl-wigner' ? 'Cat' : r.env === 'stabilizer-qec' ? 'QEC' : 'Lab';
          catByModel[key].push(`${prettyModel(r.model)} [${environment}]: ${v}`);
    });
  });
  const donutSlices = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
  const donutSvg = document.getElementById('failureDonut');
  const donutList = document.getElementById('donutList');
  const donutDetail = document.getElementById('donutDetail');
  const circ = 2 * Math.PI * 68;
  let offsetAcc = 0;
  const svgParts = donutSlices.map(([k, cnt]) => {
    const frac = cnt / Math.max(totalLiveEps, 1);
    const len = Math.max(0, frac * circ - 2.5);
    const part = `<circle data-cat="${k}" cx="90" cy="90" r="68" fill="none" stroke="${catMeta[k].color}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}" stroke-dashoffset="${(-offsetAcc).toFixed(2)}" transform="rotate(-90 90 90)" style="cursor:pointer; transition:opacity .15s;"/>`;
    offsetAcc += frac * circ;
    return part;
  });
  const failPct = Math.round(100 * (totalLiveEps - (catTotals.passed || 0)) / Math.max(totalLiveEps, 1));
  svgParts.push(`<text x="90" y="88" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="28" font-weight="800" letter-spacing="-0.04em" fill="#09090b">${failPct}%</text>`);
  svgParts.push(`<text x="90" y="106" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="11" font-weight="500" fill="#71717a">failed (${totalLiveEps} eps)</text>`);
  donutSvg.innerHTML = svgParts.join('');

  donutList.innerHTML = donutSlices.map(([k, cnt]) => `
    <button type="button" class="donut-item" data-cat="${k}" aria-pressed="false">
      <span><i class="swatch" style="background:${catMeta[k].color};"></i>${catMeta[k].label}</span>
      <strong>${cnt} (${Math.round(100 * cnt / Math.max(totalLiveEps, 1))}%)</strong>
    </button>
  `).join('');

  function selectDonutCat(k) {
    markSelected(donutList.children, [...donutList.children].find(el => el.dataset.cat === k));
    for (const slice of donutSvg.querySelectorAll('circle[data-cat]')) {
      slice.style.opacity = slice.dataset.cat === k ? '1' : '.62';
    }
    donutDetail.textContent = `${catMeta[k].label} (${catTotals[k]}/${totalLiveEps} eps): ` + (catByModel[k] || []).join(' · ');
  }
  [...donutList.children].forEach(el => { el.onclick = () => selectDonutCat(el.dataset.cat); });
  donutSvg.querySelectorAll('circle[data-cat]').forEach(el => { el.onclick = () => selectDonutCat(el.dataset.cat); });
  if (donutSlices.length) selectDonutCat(donutSlices[0][0]);

  // ===== CHART 04: SWAPPABLE-AXIS EFFICIENCY FRONTIER (EPOCH AI PATTERN) =====
  let paretoAxis = 'tokens';

  const paretoCanvas = document.getElementById('paretoCanvas');
  const paretoTip = document.getElementById('paretoTip');
  const paretoPills = [...document.querySelectorAll('#paretoAxisPills .mini-pill')];

  function drawPareto() {
    const w = paretoCanvas.clientWidth, h = paretoCanvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w || !h) return;
    paretoCanvas.width = w * dpr; paretoCanvas.height = h * dpr;
    const c = paretoCanvas.getContext('2d');
    c.scale(dpr, dpr);

    const padL = 40, padR = 24, padT = 22, padB = 40;
    const pw = w - padL - padR, ph = h - padT - padB;

    // Learnable RLVR sweet-spot band (10% - 60%)
    const y60 = padT + ph * (1 - 0.60), y10 = padT + ph * (1 - 0.10);
    c.fillStyle = 'rgba(15, 118, 110, 0.065)';
    c.fillRect(padL, y60, pw, y10 - y60);

    c.font = '500 11px "Inter", system-ui, sans-serif';
    for (let pct = 0; pct <= 100; pct += 25) {
      const y = Math.round(padT + ph * (1 - pct / 100)) + 0.5;
      c.save();
      if (pct > 0) c.setLineDash([3, 4]);
      c.strokeStyle = pct === 0 ? 'rgba(24,24,27,0.22)' : 'rgba(24,24,27,0.08)';
      c.beginPath(); c.moveTo(padL, y); c.lineTo(padL + pw, y); c.stroke();
      c.restore();
      c.fillStyle = '#71717a';
      c.textAlign = 'right';
      c.fillText(`${pct}%`, padL - 8, y + 3.5);
    }
    c.textAlign = 'left';

    const xVal = r => paretoAxis === 'tokens' ? (r.mean_tokens || 0) : (paretoAxis === 'py' ? r.mean_python_calls : r.mean_shots);
    const maxX = Math.max(...liveTomoRuns.map(xVal), paretoAxis === 'tokens' ? 18000 : (paretoAxis === 'py' ? 3.5 : 240)) * 1.15;
    const toX = v => padL + pw * (v / Math.max(maxX, 1));
    const toY = v => padT + ph * (1 - v / 100);

    for (let i = 0; i <= 4; i++) {
      const vx = (maxX * i) / 4;
      const x = Math.round(toX(vx)) + 0.5;
      c.save();
      if (i > 0) c.setLineDash([3, 4]);
      c.strokeStyle = i === 0 ? 'rgba(24,24,27,0.22)' : 'rgba(24,24,27,0.06)';
      c.beginPath(); c.moveTo(x, padT); c.lineTo(x, padT + ph); c.stroke();
      c.restore();
      c.fillStyle = '#71717a';
      c.textAlign = 'center';
      const lbl = paretoAxis === 'tokens' ? `${(vx / 1000).toFixed(0)}k` : (paretoAxis === 'py' ? vx.toFixed(1) : `${Math.round(vx)}`);
      c.fillText(lbl, x, h - 18);
    }
    c.textAlign = 'left';

    const paretoPts = [];
    const cols = ['#0f766e', '#18181b', '#52525b', '#b45309', '#d9381e'];
    liveTomoRuns.forEach((r, idx) => {
      const cx = toX(xVal(r));
      const cy = toY(r.pass_pct);
      const rad = 6 + Math.max(0, r.mean_fidelity) * 8;
      const col = cols[idx % cols.length];
      c.fillStyle = col + 'd9';
      c.beginPath(); c.arc(cx, cy, rad, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();

      const short = prettyModel(r.model).split(' ').slice(0, 2).join(' ');
      c.fillStyle = '#27272a';
      c.font = '600 11px "Inter", system-ui, sans-serif';
      const lblX = cx + rad + 6 > w - 85 ? cx - rad - 6 : cx + rad + 6;
      c.textAlign = cx + rad + 6 > w - 85 ? 'right' : 'left';
      if (w >= 560 && paretoAxis === 'tokens') c.fillText(short, lblX, cy + 4);
      c.textAlign = 'left';

      const [lo, hi] = wilson95(r.passed, r.total);
      paretoPts.push({
        label: prettyModel(r.model), x: cx, y: cy, r: rad + 6,
        html: `<strong>${prettyModel(r.model)}</strong><br>Pass@1: ${r.passed}/${r.total} (${r.pass_pct.toFixed(1)}%, CI ${lo.toFixed(0)}–${hi.toFixed(0)}%)<br>Mean Fidelity: ${r.mean_fidelity.toFixed(3)}<br>Avg Tokens: ${Math.round(r.mean_tokens || 0).toLocaleString()}<br>Python Calls: ${r.mean_python_calls.toFixed(1)} · Shots: ${r.mean_shots.toFixed(0)}/240`,
      });
    });

    c.fillStyle = '#71717a';
    c.font = '500 11px "Inter", system-ui, sans-serif';
    c.textAlign = 'center';
    const xTitle = paretoAxis === 'tokens' ? 'Avg Tokens / Episode' : (paretoAxis === 'py' ? 'Avg Sandboxed Python Calls' : 'Avg Lab Shots Used (of 240)');
    c.fillText(xTitle, padL + pw / 2, h - 3);
    c.textAlign = 'left';
    updateParetoInspector(paretoPts);
  }

  paretoPills.forEach(b => {
    b.onclick = () => {
      paretoAxis = b.dataset.x;
      markSelected(paretoPills, b);
      drawPareto();
    };
  });
  const updateParetoInspector = inspector(
    paretoCanvas, document.getElementById('paretoOptions'), paretoTip,
    (marks, x, y) => {
      let closest = -1;
      let distance = Infinity;
      marks.forEach((mark, index) => {
        const gap = Math.hypot(x - mark.x, y - mark.y);
        if (gap <= mark.r && gap < distance) {
          closest = index;
          distance = gap;
        }
      });
      return closest;
    },
  );

  markSelected(tierEnvPills, tierEnvPills[0]);
  markSelected(paretoPills, paretoPills[0]);
  const resizeCharts = new ResizeObserver(entries => {
    for (const entry of entries) {
      if (entry.target === tierCanvas) drawTierChart();
      else drawPareto();
    }
  });
  resizeCharts.observe(tierCanvas);
  resizeCharts.observe(paretoCanvas);

})();
