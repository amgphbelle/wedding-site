/* Wedding site: invitation code → details, with RSVP in a modal. Names, date and place appear only once a code checks out. */
(function () {
  var CFG = window.WEDDING_CONFIG || {};
  var API = window.WeddingAPI;
  var CODE_KEY = 'wedding-code';
  var card = document.getElementById('rsvp-card');
  var heroEl = document.getElementById('hero');
  var detailsEl = document.getElementById('details');
  var navEl = document.getElementById('section-nav');
  var navMenuEl = document.getElementById('section-nav-menu');
  var navToggleEl = document.getElementById('nav-toggle');
  var modalEl = document.getElementById('rsvp-modal');
  var modalPanelEl = modalEl ? modalEl.querySelector('.modal-panel') : null;
  var modalBodyEl = document.getElementById('rsvp-modal-body');
  var modalCloseEl = document.getElementById('rsvp-modal-close');
  var state = { code: '', data: null, rsvpSaving: false, rsvpAttempt: null, rsvpFailedForm: null };

  /* ---------- tiny DOM helpers (all guest text goes in as text, never as HTML) ---------- */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function show(nodes, footer) {
    var target = (show.intoModal && modalBodyEl) ? modalBodyEl : card;
    if (target === modalBodyEl) {
      var previousFooter = modalPanelEl.querySelector('.modal-footer');
      if (previousFooter) previousFooter.remove();
      if (footer) modalPanelEl.appendChild(footer);
      target.scrollTop = 0;
    }
    if (!show.keepCompact) target.classList.remove('compact');
    target.innerHTML = '';
    nodes.forEach(function (n) { if (n) target.appendChild(n); });
    target.classList.remove('fade-in'); void target.offsetWidth; target.classList.add('fade-in');
  }
  /* ---------- the RSVP modal ---------- */
  var modalReturnFocus = null, modalInertEls = [];
  var openDialogs = new Set(), dialogScrollX = 0, dialogScrollY = 0;
  function lockDialogScroll(dialog) {
    if (!openDialogs.size) {
      dialogScrollX = window.scrollX;
      dialogScrollY = window.scrollY;
      document.body.style.setProperty('--dialog-scroll-top', -dialogScrollY + 'px');
      document.documentElement.classList.add('modal-open');
    }
    openDialogs.add(dialog);
  }
  function unlockDialogScroll(dialog) {
    if (!openDialogs.delete(dialog) || openDialogs.size) return;
    document.documentElement.classList.remove('modal-open');
    document.body.style.removeProperty('--dialog-scroll-top');
    window.scrollTo(dialogScrollX, dialogScrollY);
  }
  // Everything outside the modal is made inert while it's open: not tabbable, not clickable, not readable by a screen reader.
  function setPageInert(on) {
    if (!modalEl || !document.body) return;
    if (on) {
      modalInertEls = [];
      var kids = document.body.children;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k === modalEl || k.tagName === 'SCRIPT') continue;
        if (!k.hasAttribute('inert')) { k.setAttribute('inert', ''); modalInertEls.push(k); }
      }
    } else {
      modalInertEls.forEach(function (k) { k.removeAttribute('inert'); });
      modalInertEls = [];
    }
  }
  function modalFocusables() {
    if (!modalPanelEl) return [];
    var list = modalPanelEl.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(list, function (n) { return n.offsetParent !== null || n === document.activeElement; });
  }
  function openModal() {
    if (!modalEl || !modalBodyEl || !modalBodyEl.firstChild) return;
    modalReturnFocus = document.activeElement;
    modalEl.hidden = false;
    lockDialogScroll(modalEl);
    setPageInert(true);
    if (modalPanelEl) modalPanelEl.focus();
  }
  function closeModal() {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    unlockDialogScroll(modalEl);
    setPageInert(false);
    if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus({ preventScroll: true });
    modalReturnFocus = null;
  }
  if (modalEl) {
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl || (e.target.classList && e.target.classList.contains('modal-backdrop'))) closeModal();
    });
    if (modalCloseEl) modalCloseEl.addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) {
      if (!modalEl || modalEl.hidden) return;
      if (e.key === 'Escape' || e.key === 'Esc') { closeModal(); return; }
      if (e.key !== 'Tab') return;
      var f = modalFocusables();
      if (!f.length) { e.preventDefault(); if (modalPanelEl) modalPanelEl.focus(); return; }
      var first = f[0], last = f[f.length - 1], inside = modalPanelEl.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    });
    // Anything that tries to focus something behind the modal gets pulled back inside.
    document.addEventListener('focusin', function (e) {
      if (modalEl.hidden || !modalPanelEl || modalPanelEl.contains(e.target)) return;
      var f = modalFocusables();
      (f.length ? f[0] : modalPanelEl).focus();
    });
  }

  function linkify(text) {
    var frag = document.createDocumentFragment(), re = /(https?:\/\/[^\s]+)/g, last = 0, m;
    text = String(text || '');
    while ((m = re.exec(text))) {
      frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(el('a', { href: m[1], target: '_blank', rel: 'noopener', text: m[1] }));
      last = m.index + m[1].length;
    }
    frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }
  function multiline(text) {
    var p = el('p');
    String(text || '').split('\n').forEach(function (line, i) { if (i) p.appendChild(el('br')); p.appendChild(linkify(line)); });
    return p;
  }

  /* ---------- states ---------- */
  // badCode: a code that didn't check out. It goes back in the box and in the message so the guest can spot a typo.
  function renderCodeEntry(message, badCode, focus) {
    var input = el('input', { id: 'code', type: 'text', inputmode: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '12', placeholder: 'Your code', 'aria-describedby': 'code-help' });
    var shown = '';
    if (badCode) {
      shown = String(badCode).trim().toUpperCase();
      if (shown.length > 24) shown = shown.slice(0, 24) + '…';
      input.value = shown;
      input.setAttribute('aria-invalid', 'true');
      var picked = false;
      input.addEventListener('focus', function () { if (!picked) { picked = true; input.select(); } });   // easy to fix or type over
    }
    var alert = el('p', { id: 'code-error', class: 'alert', role: 'alert', hidden: !badCode && !message });
    if (badCode) {
      alert.append('We couldn’t find the code ', el('strong', { class: 'bad-code' + (shown.length > 12 ? ' long' : ''), text: shown }), '. Please check it against your invitation.');
      input.setAttribute('aria-describedby', 'code-help code-error');
    } else if (message) {
      alert.textContent = message;
    }
    var missingCode = false;
    input.addEventListener('input', function () {
      if (!missingCode || !input.value.trim()) return;
      missingCode = false;
      alert.hidden = true;
      alert.textContent = '';
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', 'code-help');
    });
    var form = el('form', { class: 'code-form', onsubmit: function (e) {
      e.preventDefault();
      var code = input.value.trim();
      if (code) { load(code, true); return; }
      missingCode = true;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'code-help code-error');
      alert.hidden = false;
      alert.textContent = 'Please enter your invitation code.';
      input.focus();
    } }, [
      el('label', { for: 'code', class: 'field-label', text: 'Invitation code' }),
      el('div', { class: 'code-row' }, [input]),
      el('button', { type: 'submit', class: 'btn rsvp-continue', text: 'Submit' })
    ]);
    show([
      el('h2', { class: 'section-title', text: 'RSVP' }),
      el('p', { id: 'code-help', class: 'lead', text: 'Please open the personal link we sent you, or enter the invitation code from it.' }),
      alert,
      form
    ]);
    if (badCode && focus) { input.focus(); input.select(); }
  }

  function renderLoading() {
    show([el('div', { class: 'loading', role: 'status' }, [el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', { text: 'Retrieving details…' })])]);
  }

  function seatBadge(n) {
    return el('div', { class: 'seat-card', role: 'note', 'aria-label': n + (n === 1 ? ' seat' : ' seats') + ' reserved in your honor' }, [
      el('span', { class: 'seat-num', 'aria-hidden': 'true', text: String(n) }),
      el('span', { class: 'seat-text', 'aria-hidden': 'true' }, [n === 1 ? 'Seat reserved' : 'Seats reserved', el('br'), 'in your honor'])
    ]);
  }

  // match saved answers to invited guests by name first (in case rows were re-sorted), then by position
  function matchAnswers(invite, response) {
    var answers = new Array(invite.guests.length), pool = (response ? response.guests : []).slice();
    invite.guests.forEach(function (g, i) {
      for (var j = 0; j < pool.length; j++) if (pool[j] && pool[j].name === g.name) { answers[i] = pool[j]; pool[j] = null; return; }
    });
    invite.guests.forEach(function (g, i) {
      if (answers[i]) return;
      for (var j = 0; j < pool.length; j++) if (pool[j]) { answers[i] = pool[j]; pool[j] = null; return; }
    });
    return answers;
  }

  function clearInviteCard() {
    card.classList.remove('compact', 'fade-in');
    card.innerHTML = '';
  }

  function renderForm(openNow) {
    if (state.rsvpSaving || (state.rsvpFailedForm && modalBodyEl && modalBodyEl.contains(state.rsvpFailedForm))) {
      if (openNow) openModal();
      return;
    }
    var d = state.data, inv = d.invite, prev = d.response, answers = matchAnswers(inv, prev);
    var rows = inv.guests.map(function (g, i) {
      var a = answers[i] || {}, group = 'g' + i;
      function choice(val, text) {
        var id = group + '-' + val;
        return el('label', { class: 'choice choice-' + val, for: id }, [
          el('input', { type: 'radio', name: group, id: id, value: val, checked: a.attending === val, required: true }),
          el('span', { text: text })
        ]);
      }
      return el('fieldset', { class: 'guest', 'data-i': i }, [
        el('legend', { class: 'sr-only', text: g.name }),
        el('div', { class: 'guest-head' }, [el('span', { class: 'guest-name', text: g.name })]),
        el('div', { class: 'choices' }, [choice('yes', 'Joyfully accepts'), choice('no', 'Regretfully declines')]),
        el('p', { id: group + '-error', class: 'field-error alert', hidden: true, text: 'Choose Accept or Decline for this guest.' })
      ]);
    });
    var email = el('input', { id: 'email', type: 'email', autocomplete: 'email', maxlength: '120', placeholder: 'you@example.com', value: (prev ? prev.email : inv.email) || '' });
    var emailError = el('p', { id: 'rsvp-email-error', class: 'field-error alert', hidden: true, text: 'Enter a valid email address or leave this field blank.' });
    var msg = el('textarea', { id: 'message', rows: '3', maxlength: '1000', placeholder: 'A note for ' + (coupleNames() || 'the couple') });
    msg.value = (prev && prev.message) || '';
    var status = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    var noChangesMessage = 'Your RSVP is already saved. No changes to update.';
    var submit = el('button', { type: 'submit', form: 'rsvp-response-form', class: 'btn btn-wide', text: prev ? 'Update RSVP' : 'Submit' });
    var form = el('form', { id: 'rsvp-response-form', class: 'rsvp-form', novalidate: true, onsubmit: onSubmit }, rows.concat([
      el('div', { class: 'field' }, [el('label', { for: 'email', class: 'field-label' }, ['Email ', el('span', { class: 'optional', text: '(optional — we’ll email you a confirmation)' })]), email, emailError]),
      el('div', { class: 'field' }, [el('label', { for: 'message', class: 'field-label' }, ['Message ', el('span', { class: 'optional', text: '(optional)' })]), msg]),
    ]));
    form.addEventListener('input', function () {
      if (!status.classList.contains('form-status-confirmed')) return;
      status.textContent = '';
      status.className = 'form-status';
    });

    function markInvalid(inputs, error, invalid) {
      error.hidden = !invalid;
      inputs.forEach(function (input) {
        if (invalid) {
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', error.id);
        } else {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        }
      });
    }
    function validEmail(value) { return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
    function updateValidationSummary() {
      var missing = form.querySelectorAll('.guest.needs').length;
      var message = missing ? 'Choose a response for ' + missing + (missing === 1 ? ' guest.' : ' guests.') :
        (!emailError.hidden ? 'Check your email address.' : '');
      status.textContent = message;
      status.className = message ? 'form-status alert' : 'form-status';
    }
    rows.forEach(function (row) {
      row.addEventListener('change', function () {
        if (!row.classList.contains('needs')) return;
        row.classList.remove('needs');
        markInvalid(row.querySelectorAll('input'), row.querySelector('.field-error'), false);
        updateValidationSummary();
      });
    });
    email.addEventListener('input', function () {
      if (emailError.hidden || !validEmail(email.value.trim())) return;
      markInvalid([email], emailError, false);
      updateValidationSummary();
    });

    function setSending(sending) {
      state.rsvpSaving = sending;
      form.querySelectorAll('input, textarea').forEach(function (field) { field.disabled = sending; });
      submit.disabled = sending;
      submit.textContent = sending ? 'Sending…' : (prev ? 'Update RSVP' : 'Submit');
    }

    function onSubmit(e) {
      e.preventDefault();
      refreshRsvpDeadline();
      if (state.data.closed || state.rsvpSaving || submit.disabled) return;
      status.textContent = ''; status.className = 'form-status';
      var guests = [];
      rows.forEach(function (row, i) {
        var picked = row.querySelector('input[type=radio]:checked');
        row.classList.toggle('needs', !picked);
        markInvalid(row.querySelectorAll('input'), row.querySelector('.field-error'), !picked);
        guests.push({ name: inv.guests[i].name, attending: picked ? picked.value : '' });
      });
      var em = email.value.trim();
      markInvalid([email], emailError, !validEmail(em));
      var firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) {
        updateValidationSummary();
        firstInvalid.focus({ preventScroll: true });
        firstInvalid.closest('.guest, .field').scrollIntoView({ block: 'nearest' });
        return;
      }
      var payload = { code: inv.code, guests: guests, email: em, message: msg.value.trim() };
      var hasUnconfirmedSave = state.rsvpAttempt && state.rsvpAttempt.code === inv.code;
      if (prev && !hasUnconfirmedSave && em === (prev.email || '').trim() &&
          payload.message === (prev.message || '').replace(/\r\n?/g, '\n').trim() &&
          guests.every(function (guest, i) { return answers[i] && guest.attending === answers[i].attending; })) {
        status.className = 'form-status form-status-confirmed';
        status.textContent = noChangesMessage;
        state.rsvpFailedForm = null;
        return;
      }
      setSending(true);
      function saveUnconfirmed() {
        return fail('We couldn’t confirm whether your RSVP was saved. Your choices are still here. Please try again.');
      }
      var signature = JSON.stringify(payload);
      if (!state.rsvpAttempt || state.rsvpAttempt.signature !== signature) {
        var id = window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() :
          Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
        state.rsvpAttempt = { code: inv.code, signature: signature, id: id };
      }
      payload.submissionId = state.rsvpAttempt.id;
      API.rsvp(payload).then(function (res) {
        setSending(false);
        if (!res.ok) {
          if (res.error === 'save_unconfirmed' || res.error === 'server_error') return saveUnconfirmed();
          state.rsvpAttempt = null;
          if (res.error === 'closed') {
            state.data.closed = true;
            submit.disabled = true;
            renderSummaryOrClosed();
            if (closedToGuest(state.data)) {
              closeModal();
              card.scrollIntoView({ block: 'start' });
              return;
            }
            return fail('The RSVP deadline has passed. Please contact us directly.');
          }
          if (res.error === 'save_rejected') {
            return fail(prev ? 'We couldn’t save your changes. Your previous RSVP is still on file. Please try again.' :
              'We couldn’t save your RSVP. Please try again.');
          }
          return fail(errorText(res.error));
        }
        state.rsvpAttempt = null;
        state.rsvpFailedForm = null;
        if (res.deadlineText !== undefined) state.data.deadlineText = res.deadlineText;
        if (res.deadlineAt !== undefined) rsvpDeadlineAt = res.deadlineAt;
        if (res.closed) state.data.closed = true;
        state.data.response = res.response;
        if (closedToGuest(state.data)) {
          closeModal();
          renderSummaryOrClosed();
          card.scrollIntoView({ block: 'start' });
          return;
        }
        clearInviteCard();
        renderThanks({ emailSent: res.emailSent, emailQueued: res.emailQueued, readOnly: !!res.closed });
        updateFloat();
      }, function () {
        setSending(false);
        saveUnconfirmed();
      }).finally(refreshRsvpDeadline);
    }
    function fail(t) {
      if (!state.data.closed) state.rsvpFailedForm = form;
      status.textContent = t;
      status.className = 'form-status alert';
      return false;
    }

    var singleGuest = inv.guests.length === 1;
    var seatNote = singleGuest ? 'Our celebration is intimate, so we’ve reserved one seat for you.' : d.seatNote;
    var deadlineIntro = prev ? 'Your RSVP is saved. You can update your response until ' :
      (singleGuest ? 'Kindly reply by ' : 'Kindly reply for each guest by ');
    show.intoModal = true;   // the form lives in the modal, opened by the pinned button
    show([
      el('h2', { class: 'section-title', text: 'RSVP' }),
      seatBadge(inv.guests.length),
      seatNote ? el('p', { class: 'seat-note', text: seatNote }) : null,
      el('p', { class: 'lead rsvp-note' }, [deadlineIntro, el('strong', { class: 'rsvp-deadline', text: currentDeadline() }), '.']),
      form
    ], el('div', { class: 'modal-footer' }, [status, submit]));
    show.intoModal = false;
    if (openNow) openModal();
  }

  // The saved response appears after submitting and remains available after the deadline.
  function renderThanks(opts) {
    var r = state.data.response;
    var attending = r.guests.filter(function (g) { return g.attending === 'yes'; }).length;
    var thankYou = 'We’ll miss you, and we’re grateful you let us know.';
    if (attending && attending === r.guests.length) thankYou = 'We can’t wait to celebrate with you.';
    else if (attending) thankYou = 'Thank you for letting us know who can join us. We’re so looking forward to the day!';
    var chips = el('ul', { class: opts.readOnly ? 'answers-compact answers-stacked' : 'answers-compact' }, r.guests.map(function (g) {
      return el('li', { class: g.attending === 'yes' ? 'is-yes' : 'is-no' }, [
        el('span', { class: 'answer-name', text: g.name }),
        el('span', { class: 'answer-val', text: g.attending === 'yes' ? 'Attending' : 'Not attending' })
      ]);
    }));
    var nodes = [
      el('h2', { class: 'card-title script rsvp-thanks-title' + (opts.readOnly ? '' : ' rsvp-confirmation-title'), text: opts.readOnly ? 'Your RSVP' : 'Thank you!' }),
      el('p', { class: 'lead rsvp-thanks-lead', text: opts.readOnly ?
        'RSVPs are closed. Please contact us directly if your plans have changed.' :
        'Your RSVP has been saved. ' + thankYou }),
      chips
    ];
    if (r.message) nodes.push(el('blockquote', { class: 'note' }, [multiline(r.message)]));
    if (opts.emailSent || opts.emailQueued) {
      var from = coupleNames() || 'us';
      nodes.push(el('p', { class: 'small email-note' }, [
        opts.emailQueued ? 'We’ll send a confirmation to ' : 'A confirmation from ' + from + ' is on its way to ',
        el('strong', { text: r.email }), opts.emailQueued ? ' shortly. ' : '. ',
        'If it’s not in your inbox in a few minutes, please check your ', el('strong', { text: 'Spam' }), ' or ', el('strong', { text: 'Promotions' }),
        ' folder and mark it “Not spam”.'
      ]));
    }
    if (!opts.readOnly) {
      nodes.push(el('p', { class: 'small muted rsvp-thanks-deadline', text: 'You can change your response until ' + currentDeadline() + '.' }));
    }
    show.intoModal = true;
    show(nodes);
    show.intoModal = false;
  }

  var shownDeadlineReminders = new Set();
  var deadlineReminderTimer;
  function scheduleDeadlineReminder() {
    var data = state.data, code = state.code;
    if (splash || !data || data.closed || data.response || !data.deadlineText ||
        !modalEl || shownDeadlineReminders.has(code) ||
        (data.hero && (data.hero.mobile || data.hero.desktop) && !heroEl.classList.contains('has-photo'))) return;

    var key = 'wedding-rsvp-reminder:' + code;
    try {
      if (sessionStorage.getItem(key)) return;
    } catch (e) {}
    clearTimeout(deadlineReminderTimer);
    deadlineReminderTimer = setTimeout(function () {
      if (state.data !== data || state.code !== code) return;
      refreshRsvpDeadline();
      if (data.closed || (rsvpDeadlineAt && Date.now() >= rsvpDeadlineAt) ||
          data.response || state.rsvpSaving || openDialogs.size) return;
      try { sessionStorage.setItem(key, '1'); } catch (e) {}
      shownDeadlineReminders.add(code);
      showDeadlineReminder(data.deadlineText, data.invite.guests.length);
    }, 5000);
  }

  function showDeadlineReminder(deadlineText, guestCount) {
    var reserved = guestCount > 1 ? 'seats are reserved' : 'seat is reserved';
    var footer = el('div', { class: 'modal-footer' }, [
      el('button', { type: 'button', class: 'btn btn-wide', text: 'Continue', onclick: closeModal })
    ]);
    show.intoModal = true;
    show([
      el('h2', { class: 'card-title script rsvp-reminder-title', text: 'A gentle RSVP reminder' }),
      el('p', { class: 'lead rsvp-note', text: "Our special day is almost here and we're so excited to celebrate this beautiful moment with you!" }),
      el('p', { class: 'lead rsvp-note' }, [
        'Kindly RSVP before ', el('strong', { text: deadlineText }), ' to ensure your ' + reserved + ' for our celebration.'
      ])
    ], footer);
    show.intoModal = false;
    openModal();
  }

  function allDeclined(data) {
    var guests = data.response && data.response.guests;
    return data.allDeclined || !!(guests && guests.length && guests.every(function (guest) { return guest.attending === 'no'; }));
  }

  function closedToGuest(data) {
    return data.closed && (!data.response || allDeclined(data));
  }

  function renderSummaryOrClosed(opts) {
    opts = opts || {};
    clearInviteCard();
    if (state.data.closed) {
      var polaroid = document.getElementById('polaroid-rsvp');
      if (polaroid) polaroid.hidden = true;
      if (closedToGuest(state.data)) {
        var declined = allDeclined(state.data);
        hideCouple();
        heroEl.hidden = true;
        document.querySelector('.footer').hidden = true;
        slideshow(null);
        renderDetails(null);
        show([
          el('h2', { class: 'section-title', text: 'RSVP closed' }),
          el('p', { class: 'lead rsvp-note', text: declined ?
            'Thank you for submitting your response. We’ll miss you on our wedding day.' :
            'The deadline to RSVP has passed. We’ll miss celebrating with you on our wedding day.' })
        ]);
      }
    } else if (state.data.response && opts.justSent) renderThanks(opts);
    else if (!state.data.response) renderForm(false);
    updateFloat();
  }

  /* ---------- pinned RSVP action ---------- */
  var floatBtn = document.getElementById('rsvp-float');
  var rsvpDeadlineAt = null, rsvpDeadlineTimer;
  function refreshRsvpDeadline() {
    clearTimeout(rsvpDeadlineTimer);
    if (!rsvpDeadlineAt || !state.data || state.data.closed) return;
    var remaining = rsvpDeadlineAt - Date.now();
    if (remaining > 0) {
      rsvpDeadlineTimer = setTimeout(refreshRsvpDeadline, Math.min(remaining, 2147483647));
      return;
    }
    if (state.rsvpSaving) return; // Let the running save settle before changing the modal.
    state.data.closed = true;
    renderSummaryOrClosed();
    if (modalEl && !modalEl.hidden) {
      if (!closedToGuest(state.data)) {
        renderThanks({ readOnly: true });
        if (modalPanelEl) modalPanelEl.focus();
      } else {
        closeModal();
        card.scrollIntoView({ block: 'start' });
      }
    }
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refreshRsvpDeadline();
  });
  window.addEventListener('pageshow', refreshRsvpDeadline);
  function updateFloat() {
    var canShow = !!(state.data && !closedToGuest(state.data));
    // Once the names have scrolled away — the same moment the nav bar starts sticking to the top.
    var heroGone = heroEl ? heroEl.getBoundingClientRect().bottom <= 0 : true;
    var showBtn = canShow && heroGone;
    floatBtn.hidden = !showBtn;
    if (!showBtn) return;
    var hasResponse = !!state.data.response;
    floatBtn.classList.toggle('rsvp-float-secondary', hasResponse);
    var label = state.data.closed ? 'View my response' : (hasResponse ? 'Change my response' : 'RSVP NOW');
    if (floatBtn.textContent !== label) floatBtn.textContent = label;
  }
  window.addEventListener('scroll', updateFloat, { passive: true });
  window.addEventListener('resize', updateFloat);
  floatBtn.addEventListener('click', function (e) {
    e.preventDefault();
    refreshRsvpDeadline();
    if (!state.data) return;
    if (state.data.closed) {
      if (!closedToGuest(state.data)) {
        renderThanks({ readOnly: true });
        openModal();
      }
      return;
    }
    renderForm(true);
  });

  function renderError(message, title) {
    show([
      el('h2', { class: 'card-title rsvp-error-title', text: title || 'Something went wrong' }),
      el('p', { class: 'lead rsvp-error-lead', text: typeof message === 'string' ? message : 'We couldn’t reach our RSVP service. Please check your connection and try again.' }),
      el('button', { type: 'button', class: 'btn rsvp-continue', text: 'Try again', onclick: function () { load(state.code); } })
    ]);
  }

  /* ---------- details (only for a valid code) ---------- */
  function renderDetails(details) {
    detailsEl.innerHTML = '';
    clearNav();
    if (!details || !details.sections || !details.sections.length) { detailsEl.hidden = true; return; }
    var navTitles = [];
    details.sections.forEach(function (sec) {
      navTitles.push(sec.title);
      var items = sec.items;
      var venue = /^(ceremony|venue|reception)$/i.test(sec.title) ? venueSection(sec) : null;
      if (venue) { detailsEl.appendChild(venue); return; }
      if (/^attire\s+guide$/i.test(sec.title) && items.length) { detailsEl.appendChild(attireSection(sec)); return; }
      if (/^gifts$/i.test(sec.title) && items.length) { detailsEl.appendChild(giftsSection(sec)); return; }
      if (/^other\s+details$/i.test(sec.title) && items.length) { detailsEl.appendChild(otherDetailsSection(sec)); return; }
      if (/^reminders$/i.test(sec.title) && items.length) { detailsEl.appendChild(remindersSection(sec)); return; }
      if (/^entourage$|\bnuptials$/i.test(sec.title) && items.length) { var entSel = entourageSection(sec); detailsEl.appendChild(entSel); addFitTitle(entSel.querySelector('.ent-title')); return; }
      if (/^timeline$/i.test(sec.title) && items.length) { detailsEl.appendChild(timelineSection(sec)); return; }
      var isGallery = items.length > 0 && items.every(function (it) { return it.image && !it.text && !it.time && !it.address; });
      var isTimeline = !isGallery && items.length > 1 && items.every(function (it) { return it.time && !it.text && !it.address && !it.image; });
      var block = el('section', { class: 'detail-section' + (isTimeline ? ' timeline' : '') + (isGallery ? ' gallery' : '') }, [el('h3', { class: 'detail-title', text: sec.title })]);
      if (isGallery) {
        var grid = el('div', { class: 'gallery-grid' + (items.length === 1 ? ' one' : '') });
        items.forEach(function (it) { grid.appendChild(photo(it.image, it.heading, 'portrait')); });
        block.appendChild(grid);
      } else {
        items.forEach(function (it) {
          var mapHref = it.map || (it.address ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(it.address) : '');
          block.appendChild(el('div', { class: 'detail-item' + (it.image ? ' has-photo' : '') }, [
            it.image ? photo(it.image, it.heading, 'wide') : null,
            it.time ? el('div', { class: 'detail-time', text: it.time }) : null,
            el('div', { class: 'detail-body' }, [
              it.heading ? el('h4', { text: it.heading }) : null,
              it.text ? multiline(it.text) : null,
              it.address ? el('p', { class: 'address', text: it.address }) : null,
              mapHref ? el('a', { class: 'map-link', href: mapHref, target: '_blank', rel: 'noopener', text: 'Open in Google Maps' }) : null
            ])
          ]));
        });
      }
      detailsEl.appendChild(block);
    });
    detailsEl.hidden = false;
    renderNav(navTitles);
    updateFloat();
  }

  function closeNavMenu() {
    if (navMenuEl) navMenuEl.classList.remove('is-open');
    if (navToggleEl) navToggleEl.setAttribute('aria-expanded', 'false');
  }
  function toggleNavMenu() {
    if (!navMenuEl || !navToggleEl) return;
    var open = navMenuEl.classList.toggle('is-open');
    navToggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      var first = navMenuEl.querySelector('.nav-link');
      if (first) first.focus({ preventScroll: true });
    }
  }
  if (navToggleEl) {
    navToggleEl.addEventListener('click', function (e) { e.stopPropagation(); toggleNavMenu(); });
    document.addEventListener('click', function (e) {
      if (navMenuEl && navMenuEl.classList.contains('is-open') && navEl && !navEl.contains(e.target)) closeNavMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navMenuEl && navMenuEl.classList.contains('is-open')) {
        closeNavMenu();
        navToggleEl.focus();
      }
    });
  }

  var navScrollHandler = null;
  var lastRevealedNav = null;
  var navClickTarget = null, navClickTimer = null;
  function clearNav() {
    if (!navEl) return;
    lastRevealedNav = null;
    navClickTarget = null;
    if (navClickTimer) { clearTimeout(navClickTimer); navClickTimer = null; }
    if (navMenuEl) navMenuEl.innerHTML = '';
    if (navToggleEl) navToggleEl.hidden = true;
    closeNavMenu();
    navEl.hidden = true;
    if (navScrollHandler) {
      window.removeEventListener('scroll', navScrollHandler);
      window.removeEventListener('resize', navScrollHandler);
      navScrollHandler = null;
    }
  }

  function updateActiveNav() {
    if (!navEl) return;
    var links = Array.prototype.slice.call(navEl.querySelectorAll('.nav-link'));
    if (!links.length) return;
    var marker = window.scrollY + (navEl.offsetHeight || 0) + 72 + 72 + 8;
    var current = links[0];
    if (navClickTarget && links.indexOf(navClickTarget) >= 0) {
      current = navClickTarget;
    } else {
      links.forEach(function (link) {
        var target = document.getElementById(link.getAttribute('href').slice(1));
        if (target && target.getBoundingClientRect().top + window.scrollY <= marker) current = link;
      });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = links[links.length - 1];
    }
    links.forEach(function (link) {
      var active = link === current;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    if (lastRevealedNav !== current) {
      lastRevealedNav = current;
      revealActiveNav(current);
    }
  }

  function revealActiveNav(link) {
    if (!navEl || !link) return;
    var max = navEl.scrollWidth - navEl.clientWidth;
    if (max <= 0) return;
    var target = link.offsetLeft + link.offsetWidth / 2 - navEl.clientWidth / 2;
    target = Math.max(0, Math.min(max, target));
    if (Math.abs(navEl.scrollLeft - target) < 1) return;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (navEl.scrollTo) navEl.scrollTo({ left: target, behavior: reduce ? 'auto' : 'smooth' });
    else navEl.scrollLeft = target;
  }

  function setupScrollSpy() {
    if (!navEl || navScrollHandler) return;
    navScrollHandler = function () { updateActiveNav(); };
    lastRevealedNav = null;
    window.addEventListener('scroll', navScrollHandler, { passive: true });
    window.addEventListener('resize', navScrollHandler);
    updateActiveNav();
  }

  function slugify(t) {
    return String(t || 'section').toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
  }

  function renderNav(titles) {
    if (!navEl || !navMenuEl) return;
    navMenuEl.innerHTML = '';
    closeNavMenu();
    var rendered = [];
    for (var i = 0; i < detailsEl.children.length; i++) {
      if (detailsEl.children[i].tagName === 'SECTION') rendered.push(detailsEl.children[i]);
    }
    var links = [];
    rendered.forEach(function (section, i) {
      var base = 'section-' + slugify(titles[i] || 'section-' + (i + 1));
      var id = base, n = 2;
      while (document.getElementById(id)) { id = base + '-' + n; n++; }
      section.id = id;
      section.classList.add('nav-target');
      var label = titles[i] || 'Section ' + (i + 1);
      if (/^venue$/i.test(label)) label = 'Reception';
      if (/^entourage$|\bnuptials$/i.test(label)) label = 'Entourage';
      links.push({ label: label, target: id });
    });
    links.forEach(function (link) {
      var a = el('a', { class: 'nav-link', href: '#' + link.target, text: link.label });
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var target = document.getElementById(link.target);
        navClickTarget = a;
        if (navClickTimer) clearTimeout(navClickTimer);
        navClickTimer = setTimeout(function () { navClickTarget = null; navClickTimer = null; updateActiveNav(); }, 1000);
        updateActiveNav();
        if (target) scrollToEl(target);
        closeNavMenu();
      });
      navMenuEl.appendChild(a);
    });
    if (navToggleEl) navToggleEl.hidden = false;
    navEl.hidden = false;
    setupScrollSpy();
  }

  function clock(t) { return t.replace(/^(\d):/, '0$1:').replace(/\s+/g, '').toUpperCase(); }   // 1:45 PM -> 01:45PM

  // The Timeline design: one row per event. Its Description names the icon; any other text there
  // shows under the label. The ribbon is tied halfway.
  var TIMELINE_ICONS = ['church', 'rings', 'camera', 'cocktail', 'registration', 'dinner'];
  function timelineSection(sec) {
    var items = sec.items, half = Math.ceil(items.length / 2);
    var list = el('ol', { class: 'tl', style: '--first:' + half + ';--second:' + Math.max(1, items.length - half) });
    items.forEach(function (it, i) {
      var key = it.text.trim().toLowerCase(), icon = TIMELINE_ICONS.indexOf(key) >= 0 ? key : '';
      list.appendChild(el('li', { class: 'tl-event' + (i % 2 ? ' flip' : '') }, [
        el('div', { class: 'tl-text' }, [
          it.time ? el('p', { class: 'tl-time', text: clock(it.time) }) : null,
          it.heading ? el('p', { class: 'tl-label', text: it.heading }) : null,
          it.text && !icon ? el('p', { class: 'tl-more', text: it.text }) : null
        ]),
        icon ? el('img', { class: 'tl-icon', src: 'assets/img/timeline-' + icon + '.png', alt: '', loading: 'lazy' }) : null
      ]));
      if (i === half - 1 && items.length > 1) list.appendChild(el('li', { class: 'tl-ribbon', role: 'presentation', 'aria-hidden': 'true' }, [
        el('img', { src: 'assets/img/timeline-ribbon.png', alt: '', loading: 'lazy' })
      ]));
    });
    return el('section', { class: 'timeline-section' }, [el('h3', { class: 'venue-title', text: sec.title }), list]);
  }

  // The entourage design: one row per group, Heading = the group, Description = its names (one per
  // line or separated by semicolons; a † in front shows a gold cross). Groups are placed by their
  // heading, whatever their order in the Sheet; ones that aren't listed here go at the end.
  var ENTOURAGE = [
    [['parents of the groom'], ['parents of the bride']],
    [['principal sponsors']],
    [['best man'], ['matron of honor'], ['maid of honor']],
    [['groomsmen'], ['bridesmaids']],
    [['secondary sponsors']],
    [['candle'], ['veil'], ['cord']],
    [['ring bearer'], ['bible bearer']],
    [['coin bearer'], ['flower girl']]
  ];
  function entourageSection(sec) {
    var left = sec.items.slice();
    function plain(t) { return t.toLowerCase().replace(/s\b/g, '').replace(/\s+/g, ' ').trim(); }   // "Maids of Honor" = "Maid of Honor"
    function take(name) {
      for (var i = 0; i < left.length; i++) if (plain(left[i].heading) === plain(name)) return left.splice(i, 1)[0];
      return null;
    }
    function group(it) {
      var names = it.text.split(/[\n;]+/).map(function (n) { return n.trim(); }).filter(Boolean);
      return el('div', { class: 'ent-group' + (names.length ? '' : ' ent-sub') }, [
        it.heading ? el('h4', { text: it.heading }) : null,
        names.length ? el('ul', {}, names.map(function (n) {
          if (!/^[†✝]/.test(n)) return el('li', { text: n });
          return el('li', {}, [el('span', { class: 'ent-late' }, [   // the cross hangs to the left, so the name stays centered
            el('span', { class: 'ent-cross', 'aria-hidden': 'true' }), el('span', { class: 'sr-only', text: 'the late ' }), n.replace(/^[†✝]\s*/, '')
          ])]);
        })) : null
      ]);
    }
    function row(cells) { return el('div', { class: 'ent-row ent-' + cells.length }, cells.map(function (its) { return el('div', { class: 'ent-cell' }, its.map(group)); })); }
    var rows = [];
    ENTOURAGE.forEach(function (cells) {
      var found = cells.map(function (names) { return names.map(take).filter(Boolean); }).filter(function (c) { return c.length; });
      if (found.length) rows.push(row(found));
    });
    left.forEach(function (it) { rows.push(row([[it]])); });
    // The big title drops the trailing "Nuptials" ("Hipolito - Galon Nuptials" → "Hipolito - Galon").
    var title = String(sec.title || '').replace(/\s*nuptials\s*$/i, '').trim() || sec.title;
    return el('section', { class: 'entourage' }, [el('h3', { class: 'ent-title', text: title })].concat(rows));
  }

  /* ---------- one-line section titles: shrink the font until the text fits its column ---------- */
  var fitTitles = [], fitTimer = null;
  function fitTitle(el) {
    if (!el || !el.isConnected) return;
    var avail = el.clientWidth;
    if (!avail) return;
    el.style.fontSize = '100px';                       // measure at a fixed size, then scale
    var range = document.createRange();
    range.selectNodeContents(el);
    var width = range.getBoundingClientRect().width;
    if (!width) { el.style.fontSize = ''; el.style.visibility = ''; return; }
    var size = Math.min(140, Math.max(22, Math.floor(avail * 100 / width)));
    el.style.fontSize = size + 'px';
    el.style.visibility = '';
  }
  function fitAllTitles() {
    fitTitles = fitTitles.filter(function (el) { return el && el.isConnected; });
    fitTitles.forEach(fitTitle);
  }
  function addFitTitle(el) {
    if (!el) return;
    el.style.visibility = 'hidden';                    // hidden until the size is worked out, so it never flashes
    fitTitles.push(el);
    fitTitle(el);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAllTitles);   // re-fit once the webfont arrives
  }
  window.addEventListener('resize', function () {
    if (fitTimer) clearTimeout(fitTimer);
    fitTimer = setTimeout(fitAllTitles, 120);
  });

  // Attire Guide section: intro paragraph, then named blocks (Sponsors / Entourage / Guests).
  // Sponsors: each group gets image + all-caps label + its own dress-code lines beneath.
  // Entourage: labelled images side by side, then collective dress-code text beneath all.
  // Guests: unlabelled images side by side, then collective dress-code text, then colour swatches.
  function attireSection(sec) {
    var intro = null;
    var blocks = [];
    var currentBlock = null;
    sec.items.forEach(function (it) {
      // Keep existing public-repo PNG paths in Details working after the WebP migration.
      var image = it.image && it.image.replace(
        /^((?:(?:\.\/)?|https?:\/\/(?:www\.)?paoloandmargaret\.com\/|https?:\/\/amgphbelle\.github\.io\/wedding-site\/)assets\/img\/attire-guide-[a-z-]+)\.png(?=$|[?#])/i,
        '$1.webp'
      );
      if (!it.heading && it.text && !it.image && !currentBlock) {
        intro = it;                                                   // intro paragraph before any block
      } else if ((it.heading === 'Sponsors' || it.heading === 'Entourage' || it.heading === 'Guests') && !it.text && !it.image) {
        currentBlock = { heading: it.heading, images: [], texts: [], swatches: [], hasText: false };
        blocks.push(currentBlock);                                    // sub-title row starts a block
      } else if (it.heading && it.image && currentBlock) {
        currentBlock.images.push({ img: image, label: it.heading, code: it.text || '' });   // labelled group image
      } else if (!it.heading && it.text && !it.image && currentBlock) {
        currentBlock.texts.push(it.text);                             // collective dress-code text
        currentBlock.hasText = true;
      } else if (it.image && !it.text && currentBlock) {
        if (currentBlock.hasText) {
          currentBlock.swatches.push(image);                          // colour swatch after the text
        } else {
          currentBlock.images.push({ img: image, label: null, code: '' });   // unlabelled image before the text (guests)
        }
      }
    });
    function putBlueBeforeYellow(items, imagePath, blueFile, yellowFile) {
      var blue = items.findIndex(function (item) { return imagePath(item).split(/[?#]/)[0].split('/').pop() === blueFile; });
      var yellow = items.findIndex(function (item) { return imagePath(item).split(/[?#]/)[0].split('/').pop() === yellowFile; });
      if (yellow < 0 || blue <= yellow) return;
      var first = items[yellow];
      items[yellow] = items[blue];
      items[blue] = first;
    }
    var nodes = [];
    nodes.push(el('h3', { class: 'attire-title', text: sec.title }));
    if (intro) nodes.push(el('p', { class: 'attire-intro', text: intro.text }));
    var sponsorBlocks = blocks.filter(function (b) { return b.heading === 'Sponsors'; });
    var sideBlocks = blocks.filter(function (b) { return b.heading !== 'Sponsors'; });
    sponsorBlocks.forEach(function (block) {
      nodes.push(el('h3', { class: 'attire-sub', text: block.heading }));
      nodes.push(el('div', { class: 'attire-grid' }, block.images.map(function (img) {
        return el('div', { class: 'attire-group' }, [
          photo(img.img, null, 'portrait'),
          img.label ? el('h4', { class: 'attire-heading', text: img.label }) : null,
          img.code ? el('div', { class: 'attire-code' }, img.code.split(/[;\n]/).map(function (line) {
            var t = line.trim(); return t ? el('p', { text: t }) : null;
          }).filter(Boolean)) : null
        ]);
      })));
    });
    if (sideBlocks.length) {
      nodes.push(el('div', { class: 'attire-pair' }, sideBlocks.map(function (block) {
        if (block.heading === 'Guests') {
          putBlueBeforeYellow(block.images, function (image) { return image.img; },
            'attire-guide-guests-dusty-blue.webp', 'attire-guide-guests-butter-yellow.webp');
          putBlueBeforeYellow(block.swatches, function (image) { return image; },
            'attire-guide-dusty-blue-swatch.webp', 'attire-guide-butter-yellow-swatch.webp');
        }
        return el('div', { class: 'attire-column' }, [
          el('h3', { class: 'attire-sub', text: block.heading }),
          block.images.length ? el('div', { class: 'attire-image-row' }, block.images.map(function (img) {
            return el('div', { class: 'attire-figure' }, [
              photo(img.img, null, 'portrait'),
              img.label ? el('h4', { class: 'attire-heading', text: img.label }) : null
            ]);
          })) : null,
          block.texts.length ? el('div', { class: 'attire-code' }, block.texts.reduce(function (ps, t) {
            t.split(/[;\n]/).forEach(function (line) {
              var tt = line.trim(); if (tt) ps.push(el('p', { text: tt }));
            });
            return ps;
          }, [])) : null,
          block.swatches.length ? el('div', { class: 'attire-swatches' }, block.swatches.map(function (s) {
            return photo(s, null, 'portrait');
          })) : null
        ]);
      })));
    }
    return el('section', { class: 'attire' }, nodes);
  }

  // Gifts section: "A note on Gifts" heading, paragraphs, then two QR-code boxes side by side.
  // The heading is split at the last space: everything before it is the eyebrow, the last word is the script title.
  function giftsSection(sec) {
    var first = sec.items[0] || {};
    var headingParts = (first.heading || '').match(/^(.+)\s+(\S+)$/);
    var eyebrow = headingParts ? headingParts[1].trim() : '';
    var title = headingParts ? headingParts[2] : (sec.title || '');
    var paragraphs = [];
    var qrImages = [];
    sec.items.forEach(function (it) {
      if (it.text) paragraphs.push(it.text);
      if (it.image) qrImages.push(it.image);
    });
    var nodes = [];
    var header = [];
    if (eyebrow) header.push(el('p', { class: 'gifts-eyebrow', text: eyebrow }));
    if (title) header.push(el('h3', { class: 'gifts-title', text: title }));
    if (header.length) nodes.push(el('div', { class: 'gifts-header' }, header));
    paragraphs.forEach(function (p) { nodes.push(el('p', { class: 'gifts-text', text: p })); });
    if (qrImages.length) {
      nodes.push(el('div', { class: 'gifts-qr' }, qrImages.map(function (img) {
        return el('div', { class: 'gifts-box' }, [photo(img, null, 'portrait')]);
      })));
    }
    return el('section', { class: 'gifts' }, nodes);
  }

  // Other Details: a left-aligned script title, then one text-only row per note.
  // Blank lines in a Sheet description are kept as paragraph spacing.
  function otherDetailsSection(sec) {
    var nodes = [el('h3', { class: 'other-details-title', text: sec.title })];
    sec.items.forEach(function (it) {
      nodes.push(el('div', { class: 'other-details-item' }, [
        it.heading ? el('h4', { text: it.heading }) : null,
        it.text ? multiline(it.text) : null
      ]));
    });
    return el('section', { class: 'other-details' }, nodes);
  }

  // Polaroid RSVP card: Drive-served illustration from Settings row "Polaroid pic", public ribbon image.
  function renderPolaroidRSVP(polaroidId) {
    if (!polaroidId) return;
    var section = document.getElementById('polaroid-rsvp');
    if (!section) return;
    section.hidden = false;
    var img = document.getElementById('polaroid-img');
    if (!img) return;
    queuePhoto(polaroidId, function (url) {
      if (!url || !img) return;
      img.src = url;
      img.style.display = 'block';
    });
  }

  // Reminders: four squarish public-repo images, short label underneath each.
  var REMINDER_IMAGES = [
    'assets/img/reminders-be-on-time.webp',
    'assets/img/reminders-finish-the-event.webp',
    'assets/img/reminders-be-present.webp',
    'assets/img/reminders-enjoy-and-have-fun.webp'
  ];
  function remindersSection(sec) {
    var nodes = [el('h3', { class: 'reminders-title', text: sec.title })];
    nodes.push(el('div', { class: 'reminders-grid' }, sec.items.slice(0, REMINDER_IMAGES.length).map(function (it, i) {
      return el('div', { class: 'reminder' }, [
        el('img', { class: 'reminder-img', src: REMINDER_IMAGES[i] || REMINDER_IMAGES[REMINDER_IMAGES.length - 1], alt: '', loading: 'lazy', decoding: 'async' }),
        it.heading ? el('h4', { class: 'reminder-label', text: it.heading }) : null
      ]);
    })));
    return el('section', { class: 'reminders' }, nodes);
  }

  // The Ceremony and Venue design: the place (the row with an address or map), rows with a time as
  // the schedule, rows with a picture as captioned pictures, and the other rows as notes. The big
  // picture on the right is the place's own; without one, it's the last picture row, and the one
  // before it goes on the left under the address.
  function venueSection(sec) {
    var place = sec.items.filter(function (it) { return it.address || it.map; })[0] || sec.items.filter(function (it) { return it.image; })[0];
    if (!place) return null;
    var rest = sec.items.filter(function (it) { return it !== place; });
    var times = (place.time ? [{ time: place.time, heading: '' }] : []).concat(rest.filter(function (it) { return it.time; }));
    var pics = rest.filter(function (it) { return it.image && !it.time; });
    var notes = rest.filter(function (it) { return !it.time && !it.image; });
    var big = place.image ? place : pics.pop(), small = pics.pop();
    function picture(it) { return it ? photo(it.image, it.heading, 'venue') : null; }
    function caption(it) {
      var t = it && it !== place ? it.heading.replace(/^\[|\]$/g, '') : '';
      return t ? el('p', { class: 'venue-caption', text: t }) : null;
    }
    var where = [place.heading, place.address].filter(Boolean).join(', ');
    var mapHref = place.map || (where ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where) : '');
    var schedule = times.length ? el('dl', { class: 'venue-times' + (times.some(function (it) { return it.heading || it.text; }) ? '' : ' bare') }) : null;
    times.forEach(function (it) {
      schedule.appendChild(el('dt', { text: clock(it.time) }));
      schedule.appendChild(el('dd', { text: [it.heading, it.text].filter(Boolean).join(' – ') }));
    });
    return el('section', { class: 'venue' + (/^ceremony$/i.test(sec.title) ? ' venue-ceremony' : '') + (small ? ' venue-two' : '') }, [
      el('h3', { class: 'venue-title', text: /^venue$/i.test(sec.title) ? 'Reception' : sec.title }),
      el('div', { class: 'venue-info' }, [
        place.heading ? el('p', { class: 'venue-name', text: place.heading }) : null,
        place.address ? el('p', { class: 'venue-address', text: place.address }) : null,
        place.text ? el('div', { class: 'venue-text' }, [multiline(place.text)]) : null,
        schedule
      ]),
      small ? el('div', { class: 'venue-small' }, [picture(small), caption(small)]) : null,
      big || mapHref ? el('div', { class: 'venue-place' }, [
        picture(big), caption(big)
      ]) : null,
      notes.length ? el('div', { class: 'venue-notes' }, notes.map(function (it) {
        return el('div', {}, [
          it.heading ? el('h4', { class: 'venue-note-title', text: it.heading }) : null,
          it.text ? el('div', { class: 'venue-text' }, [multiline(it.text)]) : null
        ]);
      })) : null,
      mapHref ? el('div', { class: 'venue-map-row' }, [el('a', { class: 'venue-map', href: mapHref, target: '_blank', rel: 'noopener', text: 'View Map' })]) : null
    ]);
  }

  /* ---------- private photos: fetched through the script after the text is on screen ---------- */
  var photoCache = {}, photoQueue = [], photoBusy = 0, photoMaxBusy = 4;
  function photo(id, caption, shape, immediate) {
    var fig = el('figure', { class: 'photo photo-' + shape + ' is-loading' });
    var btn = el('button', { type: 'button', class: 'photo-btn', 'aria-label': 'View photo' + (caption ? ': ' + caption : '') });
    fig.appendChild(btn);
    if (caption && shape === 'portrait') fig.appendChild(el('figcaption', { text: caption }));
    var start = function () { queuePhoto(id, function (url) {
      if (!url) { fig.classList.remove('is-loading'); fig.classList.add('is-missing'); return; }
      var img = el('img', { src: url, alt: caption || '', loading: 'lazy', decoding: 'async' });
      img.onload = function () { fig.classList.remove('is-loading'); };
      btn.appendChild(img);
      btn.onclick = function () { openLightbox(url, caption); };
    }); };
    if (immediate || !('IntersectionObserver' in window)) start();
    else if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (ents) { if (ents[0].isIntersecting) { io.disconnect(); start(); } }, { rootMargin: '400px' });
      io.observe(fig);
    }
    return fig;
  }
  function queuePhoto(id, cb) {
    if (/^(assets\/|\.\.?\/|https?:\/\/|data:)/i.test(String(id || ''))) return cb(id);   // public repo / static image
    var key = 'wedding-photo:' + id;
    if (photoCache[id]) return cb(photoCache[id]);
    try { var saved = localStorage.getItem(key); if (saved) { photoCache[id] = saved; return cb(saved); } } catch (e) {}
    photoQueue.push({ id: id, key: key, cb: cb }); pump();
  }
  function pump() {
    while (photoBusy < photoMaxBusy && photoQueue.length) {
      var job = photoQueue.shift(); photoBusy++;
      (function (job) {
        var code = state.code;
        API.image(code, job.id).then(function (res) {
          var url = res && res.ok ? 'data:' + res.mime + ';base64,' + res.data : '';
          if (url) { photoCache[job.id] = url; try { localStorage.setItem(job.key, url); } catch (e) { /* storage full: fine */ } }
          job.cb(url);
        }).catch(function () { job.cb(''); }).then(function () { photoBusy--; pump(); });
      })(job);
    }
  }
  var lightbox = null;
  function openLightbox(url, caption) {
    if (!lightbox) {
      lightbox = el('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo', tabindex: '-1' });
      lightbox.addEventListener('click', closeLightbox);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeLightbox(); });
      document.body.appendChild(lightbox);
    }
    lightbox.innerHTML = '';
    lightbox.appendChild(el('img', { src: url, alt: caption || '' }));
    if (caption) lightbox.appendChild(el('p', { text: caption }));
    lightbox.appendChild(el('button', { type: 'button', class: 'lightbox-close', 'aria-label': 'Close', text: '×' }));
    lightbox.hidden = false; lockDialogScroll(lightbox); lightbox.focus();
  }
  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    unlockDialogScroll(lightbox);
  }

  /* ---------- flow ---------- */
  function load(code, typed) {
    clearTimeout(deadlineReminderTimer);
    clearTimeout(rsvpDeadlineTimer);
    rsvpDeadlineAt = null;
    state.rsvpFailedForm = null;
    state.code = String(code || '').trim();
    renderLoading();
    API.invite(state.code).then(function (res) {
      if (!res.ok) {
        if (res.error === 'invite_timeout') {
          endSplash(true);
          return renderError('The RSVP service took too long to respond. Please try again.');
        }
        splashReady(false);
        if (res.error === 'busy') return renderError('Our RSVP page is taking a short break. Please try again in about 10 minutes.', 'Just a moment');
        if (res.error === 'not_found') {
          state.data = null;
          forget();
          hideCouple();
          slideshow(null);
          renderDetails(null);
          renderCodeEntry('', state.code, typed);   // focus the box only if they typed it; on a phone that opens the keyboard
          updateFloat();
          return;
        }
        return renderError();
      }
      state.data = res;
      state.code = res.invite.code;
      if (closedToGuest(res)) {
        remember(state.code);
        if (API.visit) API.visit(state.code, new URLSearchParams(location.search).get('preview'));
        renderSummaryOrClosed();
        splashReady(false);
        return;
      }
      showCouple(res.couple);
      waitForHeroPhoto(res.hero).then(function () {
        splashReady(true);
        remember(state.code);
        if (API.visit) API.visit(state.code, new URLSearchParams(location.search).get('preview'));
        renderSummaryOrClosed();
        slideshow(res.slideshow || []);
        renderDetails(res.details || null);
        if (!res.closed && res.couple && res.couple.polaroidPic) renderPolaroidRSVP(res.couple.polaroidPic);
        rsvpDeadlineAt = res.deadlineAt;
        refreshRsvpDeadline();
        scheduleDeadlineReminder();
      });
    }).catch(function () { splashReady(false); renderError(); });
  }

  function remember(code) {
    try { localStorage.setItem(CODE_KEY, code); } catch (e) {}
    try { var u = new URL(location.href); u.searchParams.set('c', code); u.searchParams.delete('code'); history.replaceState(null, '', u); } catch (e) {}
  }
  function forget() {
    try { localStorage.removeItem(CODE_KEY); } catch (e) {}
    try { var u = new URL(location.href); u.searchParams.delete('c'); u.searchParams.delete('code'); history.replaceState(null, '', u); } catch (e) {}
  }
  function currentDeadline() { return (state.data && state.data.deadlineText) || 'the deadline'; }
  function errorText(code) {
    return ({
      incomplete: 'Please choose an answer for everyone.',
      guest_list_changed: 'Your invitation’s guest list has changed. Please reload the page and choose each guest’s response again.',
      bad_email: 'That email address doesn’t look right.',
      deadline_invalid: 'We couldn’t verify your RSVP deadline. Please contact us directly.',
      busy: 'Our RSVP page is taking a short break. Please try again in about 10 minutes.',
      not_found: 'This invitation code is no longer valid.'
    })[code] || 'Something went wrong. Please try again.';
  }
  function scrollToEl(n) {
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    n.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  /* ---------- names, date and place (only once a code checks out) ---------- */
  var DEFAULT_TITLE = document.title;
  function setText(id, t) { var n = document.getElementById(id); if (n) n.textContent = t || ''; }
  var currentHero = null, heroPhotoRequest = 0, heroPhotoTimedOut = false;
  function waitForHeroPhoto(hero) {
    heroPhotoTimedOut = false;
    var timer;
    var timeout = new Promise(function (resolve) {
      timer = setTimeout(function () {
        heroPhotoTimedOut = true;
        resolve(false);
      }, 10000);
    });
    return Promise.race([heroPhoto(hero).catch(function () { return false; }), timeout])
      .finally(function () { clearTimeout(timer); });
  }
  if (heroEl && window.ResizeObserver) {
    var heroText = heroEl.querySelector('.hero-text');
    var heroTextObserver = new ResizeObserver(function () {
      var textHeight = heroText.offsetHeight;
      if (textHeight) {
        var fit = Math.min(1, heroEl.clientHeight * 0.5 / textHeight);
        heroText.style.setProperty('--hero-text-fit', fit);
      }
    });
    heroTextObserver.observe(heroEl);
    heroTextObserver.observe(heroText);
  }
  var heroMedia = window.matchMedia ? window.matchMedia('(orientation: portrait)') : null;
  function heroPhoto(hero) {
    currentHero = hero || null;
    var request = ++heroPhotoRequest;
    if (!heroEl) return Promise.resolve(false);
    var previous = heroEl.querySelector('.hero-photo');
    if (!hero) {
      if (previous) previous.remove();
      heroEl.classList.remove('has-photo');
      return Promise.resolve(false);
    }
    var mobile = !!(heroMedia && heroMedia.matches);
    var id = mobile ? (hero.mobile || hero.desktop) : (hero.desktop || hero.mobile);
    if (!id) return Promise.resolve(false);
    return new Promise(function (resolve) {
      queuePhoto(id, function (url) {
        if (!url || request !== heroPhotoRequest) { resolve(false); return; }
        if (previous && previous.src === url) { resolve(true); return; }
        var img = el('img', { class: 'hero-photo', alt: '', 'aria-hidden': 'true' });
        img.onload = function () {
          if (request !== heroPhotoRequest) { resolve(false); return; }
          if (!previous && heroPhotoTimedOut && !splash) img.classList.add('hero-photo-late');
          if (previous) previous.replaceWith(img);
          else heroEl.insertBefore(img, heroEl.firstChild);
          heroEl.classList.add('has-photo');
          if (!previous && heroPhotoTimedOut) scheduleDeadlineReminder();
          resolve(true);
        };
        img.onerror = function () { resolve(false); };
        img.src = url;
      });
    });
  }
  if (heroMedia) {
    var onHeroMediaChange = function () { if (currentHero) heroPhoto(currentHero); };
    if (heroMedia.addEventListener) heroMedia.addEventListener('change', onHeroMediaChange);
    else if (heroMedia.addListener) heroMedia.addListener(onHeroMediaChange);
  }
  function showCouple(c) {
    var names = (c && c.names) || [];
    if (!names.length) { hideCouple(); return; }   // nothing set in the Sheet yet
    var full = c.full || names.join(' & '), two = names.length > 1;
    setText('name-1', names[0]); setText('name-2', two ? names[1] : '');
    var amp = document.getElementById('amp'); if (amp) amp.hidden = !two;
    setText('date-text', c.dateText);
    setText('city-text', c.place);
    var datePlace = [c.dateShort, c.place].filter(Boolean).join(' · ');
    var footerEl = document.getElementById('footer-text');
    if (footerEl) {
      footerEl.innerHTML = '';
      footerEl.appendChild(el('span', { class: 'footer-names', text: full }));
      if (datePlace) {
        footerEl.appendChild(el('span', { class: 'footer-sep', 'aria-hidden': 'true', text: ' · ' }));
        footerEl.appendChild(el('span', { class: 'footer-date-place', text: datePlace }));
      }
    }
    document.title = full || DEFAULT_TITLE;   // names only, no date or place
    document.getElementById('hero').classList.remove('locked');
  }
  function slideshow(ids) {   // photo ids from Settings, or null to take it away
    var s = window.WeddingSlideshow;
    if (!s) return;
    if (ids) s.show(ids, queuePhoto); else s.hide();
  }
  function coupleNames() {
    var c = state.data && state.data.couple;
    return c ? (c.full || (c.names || []).join(' & ')) : '';
  }
  function hideCouple() {
    heroPhoto(null);
    ['name-1', 'name-2', 'date-text', 'city-text', 'footer-text']
      .forEach(function (id) { setText(id, ''); });
    document.getElementById('hero').classList.add('locked');
    document.title = DEFAULT_TITLE;
  }

  /* ---------- monogram loading screen ----------
     The monogram starts writing itself on a full screen while the invitation loads, so nobody waits
     for the drawing to finish. With a good code, a sealed envelope follows: tapping the seal (or
     waiting a while) opens it onto the website. Without one, the screen fades and the monogram
     glides into its place at the top, still writing. Once per visit; tap or a key skips ahead. */
  var SPLASH_KEY = 'wedding-splash-seen';
  var SPLASH_MIN = 1500, SPLASH_MIN_VERIFIED = 2700, SLOW_AT = 4000, GIVE_UP = 11000;
  var ENVELOPE_LOAD = 2000;   // longest extra wait for the envelope pictures; after that, skip the envelope
  var ENVELOPE_WAIT = 5000;  // opens by itself after this long
  var ENVELOPE_GUARD = 700;   // ignore taps while it's still appearing (e.g. a double tap on the monogram)
  var splash = null;
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function startSplash() {
    var node = document.getElementById('splash');
    if (!node) return;
    if (!document.documentElement.classList.contains('splash-on')) { node.parentNode.removeChild(node); return; }
    try { sessionStorage.setItem(SPLASH_KEY, '1'); } catch (e) {}
    splash = { node: node, t0: now(), timers: [], settled: false, done: false, verified: false, hurry: false, sealedAt: 0, sealing: false, noMonogram: false, monogramReady: false, monogramDone: false, monogramPlaying: false, monogramRuns: 0 };
    splash.pictures = loadEnvelope(node);
    document.body.classList.add('no-scroll');
    node.addEventListener('click', splashTap);
    document.addEventListener('keydown', splashKey);
    splash.timers.push(setTimeout(function () { if (splash && !splash.settled && state.code) node.classList.add('slow'); }, SLOW_AT));
    splash.timers.push(setTimeout(function () { leaveMonogram(true); }, GIVE_UP));
  }
  function splashTap(e) {
    if (!splash || splash.done) return;
    if (splash.sealing && splash.sealedAt && e.target.closest('.envelope')) openEnvelope();
  }
  function splashKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!splash || splash.done) return;
    if (splash.sealing && splash.sealedAt) openEnvelope();
  }
  function loadEnvelope(node) {
    return Promise.all([].map.call(node.querySelectorAll('.envelope img'), function (img) {
      return new Promise(function (resolve, reject) { img.onload = resolve; img.onerror = reject; img.src = img.getAttribute('data-src'); });
    })).then(function () { return true; }, function () { return false; });
  }
  // the monogram is done and the page is ready: the envelope if the code checked out, otherwise the page
  function leaveMonogram(skipped) {
    if (!splash || splash.done || splash.sealing || !splash.settled) return;
    if (!splash.noMonogram && !splash.monogramDone) return;   // wait for the first complete animation
    if (!splash.verified) { endSplash(skipped); return; }
    var sp = splash, decided = false;
    function go(ready) {
      if (decided || sp.done) return;
      decided = true;
      if (ready) showEnvelope(sp); else endSplash(skipped);
    }
    sp.sealing = true;
    sp.timers.forEach(clearTimeout);
    sp.timers = [setTimeout(function () { go(false); }, ENVELOPE_LOAD)];
    sp.pictures.then(go);
  }
  function showEnvelope(sp) {
    sp.timers.forEach(clearTimeout);
    sp.sealedAt = now();
    sp.node.removeAttribute('aria-hidden');   // the seal is a real button
    sp.node.classList.add('sealed');
    sp.timers = [
      setTimeout(openEnvelope, ENVELOPE_WAIT)
    ];
  }
  function openEnvelope() {
    var sp = splash;
    if (!sp || sp.done || now() - sp.sealedAt < ENVELOPE_GUARD) return;
    if (redrawMonogram) redrawMonogram();   // it was covered partway, so it writes itself again on the page
    endSplash(false);   // the seal and the envelope fade together
  }
  // called once we know whether the code checked out (or that there's no code)
  function splashReady(verified) {
    if (!splash || splash.done || splash.settled) return;
    var sp = splash;
    sp.settled = true;
    sp.verified = verified;
    if (sp.monogramRuns < 2) sp.node.classList.remove('slow');
    leaveMonogram(sp.hurry || false);
  }
  function whenFontsReady(fn) {
    var called = false;
    function go() { if (!called) { called = true; fn(); } }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(go, go);
    setTimeout(go, 300);
  }
  function endSplash(skipped) {
    if (!splash || splash.done) return;
    var sp = splash, node = sp.node;
    sp.done = true;
    sp.timers.forEach(clearTimeout);
    document.removeEventListener('keydown', splashKey);
    var dur = skipped ? 550 : 1000;
    function finish() {
      if (node.parentNode) node.parentNode.removeChild(node);
      document.documentElement.classList.remove('splash-on');
      document.body.classList.remove('no-scroll');
      splash = null;
      if (sp.verified) scheduleDeadlineReminder();
    }
    node.querySelector('.splash-bg').style.transitionDuration = Math.round(dur * 0.75) + 'ms';
    node.classList.add('leaving');
    setTimeout(finish, dur * 0.75);
  }

  /* ---------- monogram ---------- */
  var redrawMonogram = null;   // set once the drawing is ready (and motion is welcome)
  var monogramPlayer = null;
  function startMonogram() {
    var sp = splash, mark = sp && sp.node.querySelector('.splash-mark');
    if (!window.MonogramPlayer || !window.MONOGRAM_DATA || !mark) {
      if (sp) { sp.noMonogram = true; sp.monogramDone = true; sp.monogramReady = true; if (sp.settled) leaveMonogram(sp.hurry || false); }
      return;
    }
    var canvas = document.createElement('canvas');
    canvas.id = 'monogram';
    canvas.width = 720; canvas.height = 720; canvas.hidden = true; canvas.className = 'monogram';
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'P and M monogram');
    var ghost = mark.querySelector('.splash-ghost');
    mark.appendChild(canvas);
    if (ghost) ghost.style.visibility = 'hidden';
    var player = new MonogramPlayer(canvas, window.MONOGRAM_DATA, { onEnd: onMonogramEnd });
    monogramPlayer = player;
    player.load().then(function () {
      sp.monogramReady = true;
      canvas.hidden = false;
      mark.classList.add('drawing');
      var drawFrame = player.draw;
      player.draw = function (t) {
        drawFrame.call(player, t);
        canvas.style.visibility = 'visible';
        if (ghost) { ghost.style.visibility = 'hidden'; ghost.style.opacity = '0'; }
      };
      redrawMonogram = function () { player.play(-0.5); };   // blank for half a second while the envelope fades
      canvas.addEventListener('click', function () { if (splash && !splash.sealing) playMonogram(); });
      playMonogram();   // page readiness does not cut a run short; onEnd checks it
    }).catch(function () {   // keep the static splash image
      sp.noMonogram = true; sp.monogramDone = true; sp.monogramReady = true; sp.monogramPlaying = false;
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      mark.classList.remove('drawing');
      if (ghost) ghost.style.visibility = '';
      if (sp.settled) leaveMonogram(sp.hurry || false);
    });
  }
  function setSplashStatus(text) {
    var status = document.getElementById('splash-status');
    if (status) status.textContent = text;
  }
  function playMonogram() {
    var sp = splash;
    if (!sp || sp.done || sp.sealing || !monogramPlayer || sp.monogramPlaying) return;
    sp.monogramPlaying = true;
    sp.monogramRuns++;
    if (sp.monogramRuns >= 2) {
      setSplashStatus('Retrieving details…');   // second animation: page data is still loading
      sp.node.classList.add('slow');
    }
    monogramPlayer.play(0);
  }
  function onMonogramEnd() {
    var sp = splash;
    if (!sp || sp.done) return;
    sp.monogramPlaying = false;
    sp.monogramDone = true;   // at least one complete run has finished
    if (sp.sealing) return;
    if (sp.settled) leaveMonogram(sp.hurry || false);   // page ready: stop after this run
    else if (!sp.noMonogram && !sp.done) {
      var canvas = document.getElementById('monogram'), ghost = sp.node.querySelector('.splash-ghost');
      if (canvas) canvas.style.visibility = 'hidden';
      if (ghost) { ghost.style.visibility = 'visible'; ghost.style.opacity = '1'; }
      playMonogram();   // not ready: animate again
    }
  }

  /* ---------- start ---------- */
  function init() {
    startSplash();
    startMonogram();
    var params = new URLSearchParams(location.search);
    var code = params.get('c') || params.get('code');
    if (!code) { try { code = localStorage.getItem(CODE_KEY); } catch (e) {} }
    if (code) load(code); else { renderCodeEntry(); splashReady(false); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
