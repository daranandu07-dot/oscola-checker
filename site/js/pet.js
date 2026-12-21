/*
 * Pip the hedgehog: a small helper that watches what you do on the page and
 * gives friendly tips in a speech bubble. Everything is local. Pip never
 * sends anything anywhere and only remembers (in localStorage) whether you
 * hid it.
 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var pet = $("pet");
  if (!pet) return;

  var bubble = $("pet-bubble");
  var textEl = $("pet-text");
  var actionBtn = $("pet-action");
  var body = $("pet-body");
  var STORE = "oscola-pip-hidden";

  var hideTimer = null;
  var idleTimer = null;
  var lastTypingTip = "";
  var tipIndex = 0;
  var pendingAction = null;

  var TIPS = [
    "OSCOLA 5th edn dropped ‘ibid’. Use a short form and a cross-reference, like ‘Stevens (n 1) 110’.",
    "No full stops in abbreviations: AC, not A.C. And it’s ‘v’, not ‘v.’",
    "In footnotes, write ‘s 3’, not ‘section 3’, and put a comma after the year: ‘Human Rights Act 1998, s 3’.",
    "Law reports that use the year as the volume take square brackets: [1932] AC 562.",
    "Journals with volume numbers take round brackets: (2009) 72 MLR 554.",
    "Pinpoint a paragraph of a judgment with square brackets: [42]. No ‘at’, no ‘para’.",
    "Cases with no neutral citation need a court in brackets, like (HL) or (CA).",
    "Every footnote ends with a full stop. Even the short ones!",
    "Use Perma.cc links for websites. Then you don’t need an access date.",
    "Case names go in italics. Statute names don’t."
  ];

  function isHidden() {
    try { return localStorage.getItem(STORE) === "1"; } catch (e) { return false; }
  }

  function setMood(mood) {
    pet.classList.remove("happy", "worried", "thinking");
    if (mood) pet.classList.add(mood);
  }

  // Show a message. opts: { mood, action: { label, run }, sticky }
  function say(message, opts) {
    opts = opts || {};
    if (pet.classList.contains("tucked")) return;
    textEl.textContent = message;
    setMood(opts.mood || null);
    pendingAction = opts.action || null;
    if (pendingAction) {
      actionBtn.textContent = pendingAction.label;
      actionBtn.hidden = false;
    } else {
      actionBtn.hidden = true;
    }
    bubble.classList.add("show");
    pet.classList.remove("hop");
    void pet.offsetWidth; // restart the hop animation
    pet.classList.add("hop");
    clearTimeout(hideTimer);
    if (!opts.sticky) {
      hideTimer = setTimeout(function () { bubble.classList.remove("show"); }, opts.duration || 9000);
    }
    resetIdle();
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (!$("results").hidden) return;
      say("Not sure where to start? Try the sample essay, or paste a few footnotes.", {
        mood: "thinking",
        action: { label: "Show me an example", run: function () {
          $("tab-paste").click();
          $("load-sample").click();
          $("paste-input").scrollIntoView({ behavior: "smooth", block: "center" });
          say("Here’s a messy example. Press ‘Check footnotes’ and I’ll point out the problems.");
        } }
      });
    }, 45000);
  }

  // ------------------------------------------------------------ show / hide
  function tuck() {
    pet.classList.add("tucked");
    bubble.classList.remove("show");
    body.setAttribute("aria-label", "Show Pip the hedgehog helper");
    try { localStorage.setItem(STORE, "1"); } catch (e) { /* private mode */ }
  }
  function untuck() {
    pet.classList.remove("tucked");
    body.setAttribute("aria-label", "Pip the hedgehog. Click for an OSCOLA tip.");
    try { localStorage.removeItem(STORE); } catch (e) { /* private mode */ }
  }

  $("pet-close").addEventListener("click", function () { tuck(); });

  body.addEventListener("click", function () {
    if (pet.classList.contains("tucked")) {
      untuck();
      say("I’m back! Click me any time for a tip.", { mood: "happy" });
      return;
    }
    say(TIPS[tipIndex % TIPS.length], { mood: "thinking", duration: 12000 });
    tipIndex++;
  });

  actionBtn.addEventListener("click", function () {
    var a = pendingAction;
    pendingAction = null;
    actionBtn.hidden = true;
    if (a) a.run();
  });

  // ------------------------------------------------------- watch the page
  var dropzone = $("dropzone");
  var hoveredDrop = false;
  dropzone.addEventListener("dragenter", function (e) {
    var items = e.dataTransfer && e.dataTransfer.items;
    var f = items && items[0];
    if (f && f.kind === "file" && f.type && f.type.indexOf("wordprocessingml") === -1) {
      say("Hmm, that doesn’t look like a Word .docx file. I can only read .docx.", { mood: "worried" });
    } else {
      say("Drop it here! I’ll read the footnotes right in your browser.", { mood: "happy" });
    }
  });
  dropzone.addEventListener("mouseenter", function () {
    if (hoveredDrop) return;
    hoveredDrop = true;
    say("Word .docx files only. If yours is a .doc or PDF, open it in Word and choose Save As › Word Document.", { mood: "thinking" });
  });

  $("file-input").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0];
    if (f && /\.docx$/i.test(f.name)) say("Ooh, " + f.name + ". Let me have a look…", { mood: "thinking" });
  });

  $("tab-paste").addEventListener("click", function () {
    say("Put one footnote on each line. Numbers at the start are fine. Pasting loses italics, so I can’t check those here.", { mood: "thinking" });
  });

  $("check-paste").addEventListener("click", function () {
    var raw = $("paste-input").value.trim();
    if (raw && raw.split(/\n/).length === 1 && /\.\s+\d{1,3}\s+[A-Z]/.test(raw)) {
      setTimeout(function () {
        say("It looks like several footnotes ended up on one line. Put each one on its own line so I can number them properly.", { mood: "worried" });
      }, 400);
    }
  });

  // Live hints while typing in the paste box.
  var typingTimer = null;
  $("paste-input").addEventListener("input", function () {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(function () {
      var text = $("paste-input").value;
      var hint = null;
      if (/\bibid\b/i.test(text)) hint = "Psst, I spotted ‘ibid’. OSCOLA 5th edn doesn’t use it any more. I’ll suggest a replacement when you check.";
      else if (/\b(?:[A-Z]\.){2,}/.test(text)) hint = "I see full stops in an abbreviation (like A.C. or J.G.). OSCOLA leaves them out.";
      else if (/\bsection\s+\d/.test(text)) hint = "In footnotes, ‘section 3’ becomes ‘s 3’.";
      else if (/\be\.g\.|\bi\.e\./.test(text)) hint = "Small thing: it’s ‘eg’ and ‘ie’, with no full stops.";
      else if (/\bsupra\b|\bop\.?\s*cit\b/i.test(text)) hint = "Latin gadgets like ‘supra’ and ‘op cit’ aren’t used in OSCOLA. Use ‘(n 3)’ instead.";
      if (hint && hint !== lastTypingTip) {
        lastTypingTip = hint;
        say(hint, { mood: "worried" });
      }
    }, 900);
  });

  // Turning off the Errors filter hides the important stuff.
  Array.prototype.forEach.call(document.querySelectorAll(".filters input[value='error']"), function (cb) {
    cb.addEventListener("change", function () {
      if (!cb.checked) say("Careful, the errors are hidden now. Those are the ones most likely to cost you marks.", { mood: "worried" });
    });
  });

  // Something went wrong (wrong file, empty paste, unreadable file).
  document.addEventListener("oscola:problem", function (e) {
    var msg = e.detail && e.detail.message ? e.detail.message : "";
    var nice;
    if (/\.docx file/.test(msg)) nice = "Oops, I can only read Word .docx files. In Word, choose File › Save As › Word Document (.docx), then try again.";
    else if (/Paste at least one/.test(msg)) nice = "The box is empty! Paste your footnotes first, one per line.";
    else if (/No footnotes/.test(msg)) nice = "I couldn’t find any footnotes in that file. If your references are in the main text, paste them in the other tab instead.";
    else if (/20 MB/.test(msg)) nice = "That file is too big for me. Try saving a copy without pictures.";
    else nice = "Something went wrong reading that. Try opening it in Word and saving it again.";
    say(nice, { mood: "worried", duration: 12000 });
  });

  // A report is ready.
  document.addEventListener("oscola:report", function (e) {
    var d = e.detail;
    var c = d.counts;
    if (!c.error && !c.warning && !c.info) {
      say("Lovely! I couldn’t find any problems in " + d.footnotes + " footnote" + (d.footnotes === 1 ? "" : "s") + ". Still give them a final read, as I only check format.", { mood: "happy", duration: 12000 });
      return;
    }
    var parts = [];
    if (c.error) parts.push(c.error + " error" + (c.error === 1 ? "" : "s"));
    if (c.warning) parts.push(c.warning + " warning" + (c.warning === 1 ? "" : "s"));
    var head = parts.length ? "I found " + parts.join(" and ") + ". " : "Only a few small notes. ";
    var first = d.first;
    var tip = first ? "Start with footnote " + first.footnote + ": " + first.message : "";
    say(head + tip, {
      mood: c.error ? "worried" : "thinking",
      sticky: true,
      action: first ? { label: "Take me there", run: function () {
        var card = document.querySelector('.footnote[data-fn="' + first.footnote + '"]');
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.remove("flash");
          void card.offsetWidth;
          card.classList.add("flash");
        }
        say("Fix this one, then work down the list. Each card shows the OSCOLA section if you want to check the rule.", { mood: "happy" });
      } } : null
    });
  });

  // A flag was marked "not a problem".
  var dismissCount = 0;
  document.addEventListener("oscola:dismiss", function () {
    dismissCount++;
    if (dismissCount === 1) {
      say("Got it, I’ll hide that one. If I’m being too strict, the ‘Copy feedback’ box at the bottom helps fix my rules.", { mood: "thinking" });
    } else if (dismissCount === 5) {
      say("That’s five flags you’ve hidden. Do double-check them against the OSCOLA guide. I’m sometimes too fussy, but not always!", { mood: "worried" });
    }
  });

  // --------------------------------------------------------------- start
  if (isHidden()) {
    pet.classList.add("tucked");
    body.setAttribute("aria-label", "Show Pip the hedgehog helper");
  } else {
    setTimeout(function () {
      say("Hi, I’m Pip! I’ll keep an eye on your footnotes and tell you if something looks wrong.", { mood: "happy" });
    }, 900);
  }
  resetIdle();
})();
