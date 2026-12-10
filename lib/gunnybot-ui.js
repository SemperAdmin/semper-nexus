// GunnyBot (GenAI.mil) user interface: Explain on a card, follow-up
// questions, the key form and the helper setup steps.
//
// PLANNED CAPABILITY, NOT SHIPPED. This file and lib/genai.js are included in
// a build only when it is made with GENAI_ENABLED=true (see vite.config.js).
// Every deployed build is made without it, so neither file reaches dist/ and
// app.js shows the "GunnyBot helper not yet available" notice instead.
//
// Moved out of app.js unchanged so the build can leave it out as a whole
// file. Loaded as a classic script after lib/genai.js and before app.js;
// app.js calls window.NexusGunnyBotUI when it is present.
(function () {
  'use strict';

  // ============================================================================
  // GenAI.mil: Explain on a card, Ask over the results shown
  // lib/genai.js holds the logic (key, loopback check, chat adapter, PII screen,
  // prompts). This block is the DOM. Model output is only ever set with
  // textContent, never innerHTML. Off the local helper both features open the
  // setup panel instead, because api.genai.mil refuses browser calls.
  // ============================================================================
  const genaiState = {
    model: window.NexusGenAI ? window.NexusGenAI.DEFAULT_MODEL : '',
    models: [],
    busy: false,
    confirmedQuestion: null, // health-term question the user has been warned about
    showError: null,
    explained: new WeakMap(), // item -> last explanation text
    threads: new WeakMap() // item -> follow-up turns, explanation first
  };

  function genaiEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (text !== undefined) {
      el.textContent = text;
    }
    return el;
  }

  function genaiButton(label, className, onClick) {
    const btn = genaiEl('button', `genai-btn ${className || ''}`.trim(), label);
    btn.type = 'button';
    if (onClick) {
      btn.addEventListener('click', onClick);
    }
    return btn;
  }

  function genaiOnHelper() {
    return !!(window.NexusGenAI && window.NexusGenAI.loopbackApiBase() !== null);
  }

  // One request at a time: a completion bills STARK credits.
  function setGenAiBusy(busy) {
    genaiState.busy = busy;
    document.querySelectorAll('.genai-explain-btn, .genai-followup-btn').forEach(btn => {
      btn.disabled = busy;
    });
  }

  // The GunnyBot overlay. lib/a11y.js supplies the focus trap, Escape and
  // focus restore; without it the overlay still opens and closes.
  let genaiTrap = null;

  function openGenAiPanel(focusSelector, opener) {
    const panel = document.getElementById('genaiAsk');
    if (!panel) {
      return;
    }
    renderGenAiPanel();
    panel.classList.remove('hidden');
    if (window.NexusA11y && typeof window.NexusA11y.trapModal === 'function') {
      genaiTrap = window.NexusA11y.trapModal(panel, opener || document.activeElement);
    }
    const target = focusSelector ? panel.querySelector(focusSelector) : null;
    if (target) {
      // After the trap's own deferred focus on the first control.
      setTimeout(() => target.focus(), 10);
    } else if (!genaiTrap) {
      const close = document.getElementById('closeGenAiModal');
      if (close) {
        close.focus();
      }
    }
  }

  function closeGenAiPanel() {
    const panel = document.getElementById('genaiAsk');
    if (genaiTrap) {
      genaiTrap.close();
      genaiTrap = null;
      return;
    }
    if (panel) {
      panel.classList.add('hidden');
    }
  }

  function genaiSafeHref(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
  }

  function buildGenAiSetup() {
    const G = window.NexusGenAI;
    const wrap = genaiEl('section', 'genai-setup');
    wrap.setAttribute('aria-label', 'About GunnyBot and the local helper');
    if (!G.HELPER_DOWNLOAD_ENABLED) {
      const h = genaiEl('h2', '', 'GunnyBot helper not yet available');
      h.style.fontSize = '1.1rem';
      wrap.appendChild(h);
      wrap.appendChild(genaiEl('p', '',
        'GunnyBot explains your work using GenAI.mil through a small helper that runs on your own computer. ' +
        'The helper is not available for download until this app is approved for official use.'));
      wrap.appendChild(genaiEl('p', 'genai-muted',
        'How it would work: the helper runs only on your computer, talks only to GenAI.mil, ' +
        'and keeps your key in memory only.'));
      return wrap;
    }
    const heading = genaiEl('h2', '', 'Set up GunnyBot on this computer');
    heading.style.fontSize = '1.1rem';
    wrap.appendChild(heading);
    wrap.appendChild(genaiEl('p', 'genai-muted',
      'GenAI.mil only answers through a small helper running on your own computer. You set it up once. ' +
      'It needs Python 3.9 or later, and Anaconda counts.'));

    const steps = genaiEl('ol');

    // Step 1: the script
    const s1 = genaiEl('li');
    s1.appendChild(genaiEl('p', '', 'Download the helper and save it in your Downloads folder.'));
    const row1 = genaiEl('div', 'genai-row');
    const dl = genaiEl('a', 'genai-btn', `Download ${G.HOST_SCRIPT_NAME}`);
    dl.href = G.hostDownloadHref(G.HOST_SCRIPT_NAME);
    dl.setAttribute('download', G.HOST_SCRIPT_NAME);
    const nt = genaiEl('a', 'genai-btn', `Open ${G.HOST_SCRIPT_NAME} in a new tab`);
    nt.href = G.HOST_SCRIPT_PUBLIC_URL;
    nt.target = '_blank';
    nt.rel = 'noopener noreferrer';
    row1.append(dl, nt);
    s1.appendChild(row1);
    s1.appendChild(genaiEl('p', 'genai-muted',
      'If the browser says the file is not commonly downloaded, choose Keep. If the download does not start, ' +
      `use Open in a new tab, press Ctrl+S, and save it as ${G.HOST_SCRIPT_NAME} in Downloads.`));
    steps.appendChild(s1);

    // Step 2: the starter
    const s2 = genaiEl('li');
    s2.appendChild(genaiEl('p', '',
      'Download the starter, save it in the same folder, and double-click it. It finds Python, Anaconda included, and starts the helper.'));
    const bat = genaiEl('a', 'genai-btn', `Download ${G.HOST_LAUNCHER_NAME}`);
    bat.href = G.hostDownloadHref(G.HOST_LAUNCHER_NAME);
    bat.setAttribute('download', G.HOST_LAUNCHER_NAME);
    s2.appendChild(bat);
    s2.appendChild(genaiEl('p', 'genai-muted', 'If Windows says it protected your PC, choose More info, then Run anyway.'));
    const adv = genaiEl('details');
    adv.appendChild(genaiEl('summary', '', 'Advanced: start it from PowerShell instead'));
    adv.appendChild(genaiEl('p', 'genai-muted', 'Open PowerShell from the Start menu, paste this command, and press Enter.'));
    const pre = genaiEl('pre', 'genai-launch-command', G.HOST_LAUNCH_COMMAND);
    pre.setAttribute('aria-label', 'PowerShell command');
    const copy = genaiButton('Copy command', '', async () => {
      try {
        await navigator.clipboard.writeText(G.HOST_LAUNCH_COMMAND);
        copy.textContent = 'Copied';
      } catch {
        // Clipboard refused. The command sits in a selectable box above.
      }
    });
    adv.append(pre, copy);
    adv.appendChild(genaiEl('p', 'genai-muted', 'Saved the file somewhere else? Change the path at the end of the command.'));
    s2.appendChild(adv);
    steps.appendChild(s2);

    // Steps 3 and 4
    const s3 = genaiEl('li');
    s3.append('A new tab opens at ', genaiEl('code', '', G.HOST_DEFAULT_ORIGIN), '. Use Semper Nexus in that tab, and use GunnyBot Explain or Ask GunnyBot there.');
    steps.appendChild(s3);
    steps.appendChild(genaiEl('li', '', 'Keep the helper window open while you use it. Closing the window stops the helper.'));
    wrap.appendChild(steps);

    wrap.appendChild(genaiEl('p', 'genai-muted',
      `The browser keeps saved filters and cached data separately for each address. What you saved in this tab does not appear in the ${G.HOST_DEFAULT_ORIGIN} tab. ` +
      'If GenAI.mil says your key is locked, open the unlock link it gives and sign in with your CAC.'));
    return wrap;
  }

  function buildGenAiForm() {
    const G = window.NexusGenAI;
    const frag = document.createDocumentFragment();

    frag.appendChild(genaiEl('p', 'genai-notice',
      'GenAI.mil is authorized for CUI and PII, including names, SSNs and DoD ID numbers. Do not enter PHI (protected health information).'));

    // Key (memory only) and model
    const keyBox = genaiEl('div', 'genai-row');
    keyBox.id = 'genaiKeyBox';
    const modelBox = genaiEl('div', 'genai-row');
    const errorBox = genaiEl('p', 'genai-error hidden');
    errorBox.id = 'genaiError';
    errorBox.setAttribute('role', 'alert');

    const showError = (msg) => {
      errorBox.textContent = msg || '';
      errorBox.classList.toggle('hidden', !msg);
    };
    genaiState.showError = showError;

    const renderKey = () => {
      keyBox.textContent = '';
      modelBox.textContent = '';
      if (G.hasKey()) {
        keyBox.appendChild(genaiEl('span', 'genai-muted', 'Key held in this tab only. Enter it again after a reload.'));
        keyBox.appendChild(genaiButton('Forget key', '', () => {
          G.clearKey();
          genaiState.models = [];
          genaiState.confirmedQuestion = null;
          showError('');
          renderKey();
        }));
        const label = genaiEl('label', '', 'Model ');
        let field;
        if (genaiState.models.length > 0) {
          field = genaiEl('select');
          genaiState.models.forEach(m => {
            const opt = genaiEl('option', '', m);
            opt.value = m;
            field.appendChild(opt);
          });
          field.value = genaiState.model;
        } else {
          field = genaiEl('input');
          field.type = 'text';
          field.value = genaiState.model;
        }
        field.id = 'genaiModel';
        field.addEventListener('change', () => {
          genaiState.model = field.value.trim() || G.DEFAULT_MODEL;
        });
        label.appendChild(field);
        modelBox.appendChild(label);
      } else {
        const input = genaiEl('input');
        input.type = 'password';
        input.id = 'genaiKeyInput';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.placeholder = 'Paste your STARK key';
        input.setAttribute('aria-label', 'GenAI.mil STARK key');
        const use = genaiButton('Use key', '', async () => {
          const k = input.value.trim();
          if (!k) {
            return;
          }
          G.setKey(k);
          input.value = '';
          showError('');
          const res = await G.listModels(k);
          if (res.ok) {
            genaiState.models = res.models;
            if (res.models.length > 0 && res.models.indexOf(genaiState.model) === -1) {
              genaiState.model = res.models[0];
            }
          } else {
            showError(res.error);
          }
          renderKey();
        });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            use.click();
          }
        });
        keyBox.append(input, use);
        keyBox.appendChild(genaiEl('span', 'genai-muted',
          'The key stays in memory. It is never saved to the browser, so enter it again after a reload.'));
      }
    };
    renderKey();
    frag.append(keyBox, modelBox);

    const how = genaiEl('p', 'genai-muted',
      'Press GunnyBot Explain on any card. Then ask follow-up questions in the box under its explanation.');
    frag.append(how, errorBox);
    return frag;
  }

  function renderGenAiPanel() {
    const body = document.getElementById('genaiAskBody');
    if (!body || !window.NexusGenAI) {
      return;
    }
    const wantSetup = !genaiOnHelper();
    const hasSetup = !!body.querySelector('.genai-setup');
    const hasForm = !!body.querySelector('#genaiKeyBox');
    if (wantSetup && !hasSetup) {
      body.textContent = '';
      body.appendChild(buildGenAiSetup());
    } else if (!wantSetup && !hasForm) {
      body.textContent = '';
      body.appendChild(buildGenAiForm());
    }
  }

  // Explain: send this card's own text. The result shows in the card's details row.
  function createExplainButton(item, detailsRow) {
    const btn = genaiButton('GunnyBot Explain', 'genai-explain-btn');
    btn.setAttribute('aria-label', `GunnyBot Explain ${item.id || 'this item'}`);
    btn.disabled = genaiState.busy;
    btn.addEventListener('click', () => explainItem(item, detailsRow, btn));
    return btn;
  }

  // Follow-up questions on one explained card. The conversation stays with the
  // card: GunnyBot sees the card text, its explanation and the earlier turns.
  function buildFollowup(item) {
    const G = window.NexusGenAI;
    const wrap = genaiEl('div', 'genai-followup');
    const thread = genaiEl('div', 'genai-thread');
    thread.setAttribute('aria-live', 'polite');
    const label = genaiEl('label', '', 'Ask a follow-up about this item');
    const q = genaiEl('textarea');
    q.rows = 2;
    q.maxLength = 1000;
    q.placeholder = 'Example: Who has to act on this, and by when?';
    const fieldId = `genaiFollowup${Math.random().toString(36).slice(2, 9)}`;
    q.id = fieldId;
    label.htmlFor = fieldId;
    const err = genaiEl('p', 'genai-error hidden');
    err.setAttribute('role', 'alert');
    const showErr = (msg) => {
      err.textContent = msg || '';
      err.classList.toggle('hidden', !msg);
    };
    let confirmed = null;
    const ask = genaiButton('Ask GunnyBot', 'genai-btn--primary genai-followup-btn', async () => {
      if (genaiState.busy) {
        return;
      }
      const question = q.value.trim();
      if (!question) {
        return;
      }
      if (!G.hasKey()) {
        showErr('Enter your GenAI.mil key in the GunnyBot window first.');
        openGenAiPanel('#genaiKeyInput', ask);
        return;
      }
      const scan = G.scanForSensitiveData(question);
      if (scan.blocked) {
        confirmed = null;
        showErr(scan.message);
        return;
      }
      // An SSN or EDIPI pattern asks once. A second press on the same text sends it.
      if (scan.warn && confirmed !== question) {
        confirmed = question;
        showErr(scan.message);
        return;
      }
      confirmed = null;
      showErr('');
      const turns = genaiState.threads.get(item) || [];
      setGenAiBusy(true);
      ask.textContent = 'Asking GunnyBot...';
      try {
        const res = await G.chat({
          apiKey: G.getKey(),
          model: genaiState.model,
          messages: G.buildFollowupMessages(item, turns, question)
        });
        if (!res.ok) {
          showErr(res.error);
          return;
        }
        turns.push({ role: 'user', content: question }, { role: 'assistant', content: res.text });
        genaiState.threads.set(item, turns);
        thread.appendChild(genaiEl('p', 'genai-followup-q', `You asked: ${question}`));
        thread.appendChild(genaiEl('p', 'genai-answer-text', res.text));
        if (res.requestId) {
          thread.appendChild(genaiEl('p', 'genai-muted', `Request ID ${res.requestId}.`));
        }
        q.value = '';
      } finally {
        setGenAiBusy(false);
        ask.textContent = 'Ask GunnyBot';
        q.focus();
      }
    });
    ask.disabled = genaiState.busy;
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        ask.click();
      }
    });
    wrap.append(thread, label, q, ask, err);
    return wrap;
  }

  async function explainItem(item, detailsRow, btn) {
    const G = window.NexusGenAI;
    if (!G) {
      return;
    }
    if (!genaiOnHelper()) {
      openGenAiPanel();
      return;
    }
    let box = detailsRow.querySelector('.genai-explain');
    // A finished explanation toggles open and closed; it is not asked for twice.
    if (box && genaiState.explained.has(item)) {
      detailsRow.style.display = detailsRow.style.display === 'block' ? 'none' : 'block';
      return;
    }
    if (!G.hasKey()) {
      openGenAiPanel('#genaiKeyInput');
      if (genaiState.showError) {
        genaiState.showError('Enter your GenAI.mil key, then press GunnyBot Explain again.');
      }
      return;
    }
    if (genaiState.busy) {
      return;
    }
    if (!box) {
      box = genaiEl('div', 'genai-explain');
      box.setAttribute('aria-live', 'polite');
      detailsRow.querySelector('.compact-details-content').appendChild(box);
    }
    box.textContent = 'Explaining...';
    detailsRow.style.display = 'block';
    setGenAiBusy(true);
    try {
      const res = await G.chat({
        apiKey: G.getKey(),
        model: genaiState.model,
        messages: G.buildExplainMessages(item)
      });
      box.textContent = '';
      if (res.ok) {
        genaiState.explained.set(item, res.text);
        genaiState.threads.set(item, [{ role: 'assistant', content: res.text }]);
        box.appendChild(genaiEl('p', 'genai-answer-text', res.text));
        box.appendChild(genaiEl('p', 'genai-muted',
          'Explained from this card\'s text only. Check the source document before acting.' +
          (res.requestId ? ` Request ID ${res.requestId}.` : '')));
        box.appendChild(buildFollowup(item));
      } else {
        box.appendChild(genaiEl('p', 'genai-error', res.error));
      }
    } finally {
      setGenAiBusy(false);
      btn.focus();
    }
  }

  function initGenAi() {
    const panel = document.getElementById('genaiAsk');
    if (!panel || !window.NexusGenAI) {
      return;
    }
    const closeBtn = document.getElementById('closeGenAiModal');
    if (closeBtn) {
      closeBtn.addEventListener('click', closeGenAiPanel);
    }
    // Close on a click on the backdrop, outside the overlay content.
    panel.addEventListener('click', (e) => {
      if (e.target === panel) {
        closeGenAiPanel();
      }
    });
    // Escape when the focus trap is unavailable (the trap handles it itself).
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !genaiTrap) {
        closeGenAiPanel();
      }
    });
    // Header button: open the overlay. Off the helper it shows the setup steps.
    // On the helper it lands on the key field, or on the question box once a
    // key is held.
    const headerBtn = document.getElementById('gunnyBotBtn');
    if (headerBtn) {
      headerBtn.addEventListener('click', () => {
        const G = window.NexusGenAI;
        const focus = genaiOnHelper() && !G.hasKey() ? '#genaiKeyInput' : null;
        openGenAiPanel(focus, headerBtn);
      });
    }
  }

  window.NexusGunnyBotUI = {
    init: initGenAi,
    createExplainButton: createExplainButton
  };
})();
