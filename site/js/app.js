/*
 * Page logic: tabs, file input, running the checks and drawing the report.
 * All text from the user's document is written with textContent, never
 * innerHTML, so nothing in a document can run as code on this page.
 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var state = { footnotes: [], issues: [], source: "" };

  var SEVERITY_LABEL = { error: "Error", warning: "Warning", info: "Note" };
  var SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

  var SAMPLE = [
    "1 Donoghue v Stevenson [1932] AC 562.",
    "2 Ibid 580.",
    "3 Caparo Industries plc v Dickman (1990) 2 AC 605 (HL).",
    "4 Human Rights Act 1998 section 3.",
    "5 J.G. Fleming, The Law of Torts (9th ed, LBC 1998) p 151.",
    "6 Corr v IBC Vehicles Ltd [2008] UKHL 13 [2008] 1 AC 884, para 12.",
    "7 Alison L Young, \"In Defence of Due Deference\" [2009] 72 MLR 554",
    "8 See above.",
    "9 Robert Stevens, Torts and Rights (OUP 2007) 110–12.",
    "10 Stevens (n 9) 45."
  ].join("\n");

  // ------------------------------------------------------------------ tabs
  var tabs = [$("tab-docx"), $("tab-paste")];
  function selectTab(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { selectTab(t); });
    t.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        var next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        selectTab(next);
        next.focus();
      }
    });
  });

  // ---------------------------------------------------------------- status
  function setStatus(msg, isError) {
    var el = $("status");
    el.textContent = msg || "";
    el.className = "status" + (isError ? " error" : "");
    if (isError && msg) emit("oscola:problem", { message: msg });
  }

  // Lets the helper pet (pet.js) react to what happens on the page.
  function emit(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* old browser */ }
  }

  // ------------------------------------------------------------ file input
  var dropzone = $("dropzone");
  var fileInput = $("file-input");

  function handleFile(file) {
    if (!file) return;
    $("file-name").textContent = file.name;
    setStatus("Reading " + file.name + "…");
    window.OscolaExtract.extractFootnotes(file).then(function (footnotes) {
      if (!footnotes.length) {
        $("results").hidden = true;
        setStatus("No footnotes or endnotes were found in " + file.name + ". If your citations are in the body text, paste them into the ‘Paste footnotes’ tab instead.", true);
        return;
      }
      run(footnotes, file.name);
    }).catch(function (err) {
      $("results").hidden = true;
      setStatus(err && err.message ? err.message : "Sorry, that file couldn’t be read.", true);
    });
  }

  fileInput.addEventListener("change", function () {
    handleFile(fileInput.files[0]);
    fileInput.value = "";
  });
  ["dragenter", "dragover"].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add("dragging"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.remove("dragging"); });
  });
  dropzone.addEventListener("drop", function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handleFile(f);
  });

  // ----------------------------------------------------------------- paste
  $("load-sample").addEventListener("click", function () {
    $("paste-input").value = SAMPLE;
    $("paste-input").focus();
  });
  $("check-paste").addEventListener("click", function () {
    var text = $("paste-input").value;
    var footnotes = window.OscolaRules.parsePasted(text);
    if (!footnotes.length) {
      setStatus("Paste at least one footnote first.", true);
      return;
    }
    run(footnotes, "pasted text");
  });

  // ------------------------------------------------------------------- run
  function run(footnotes, source) {
    state.footnotes = footnotes;
    state.source = source;
    state.issues = window.OscolaRules.checkFootnotes(footnotes);
    setStatus("");
    render();
    var counts = { error: 0, warning: 0, info: 0 };
    var live = state.issues.filter(function (i) { return !isDismissed(i); });
    live.forEach(function (i) { counts[i.severity]++; });
    var first = live.slice().sort(function (a, b) {
      return ({ error: 0, warning: 1, info: 2 })[a.severity] - ({ error: 0, warning: 1, info: 2 })[b.severity] || a.footnote - b.footnote;
    })[0] || null;
    emit("oscola:report", { footnotes: footnotes.length, counts: counts, first: first, source: source });
    $("results").hidden = false;
    $("summary").focus();
  }

  function activeSeverities() {
    var out = {};
    Array.prototype.forEach.call(document.querySelectorAll(".filters input[value]"), function (cb) {
      out[cb.value] = cb.checked;
    });
    return out;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ------------------------------------------------- "Not a problem" store
  // Dismissed flags are saved only in this browser (localStorage), keyed by
  // the rule, the flagged text and the footnote text, so the same footnote
  // stays dismissed next time. Nothing is ever sent anywhere.
  var DISMISS_KEY = "oscola-dismissed-v1";
  function loadDismissed() {
    try { return JSON.parse(localStorage.getItem(DISMISS_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveDismissed(d) {
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(d)); } catch (e) { /* private mode: keep for this visit only */ }
  }
  var dismissed = loadDismissed();
  function issueKey(i) {
    var f = footnoteByNumber(i.footnote);
    return i.ruleId + "|" + i.found + "|" + (f ? f.text : "");
  }
  function footnoteByNumber(n) {
    for (var k = 0; k < state.footnotes.length; k++) if (state.footnotes[k].number === n) return state.footnotes[k];
    return null;
  }
  function isDismissed(i) { return Object.prototype.hasOwnProperty.call(dismissed, issueKey(i)); }
  function dismiss(i) {
    var f = footnoteByNumber(i.footnote);
    dismissed[issueKey(i)] = { ruleId: i.ruleId, severity: i.severity, message: i.message, found: i.found, ref: i.ref, footnote: f ? f.text : "", at: new Date().toISOString().slice(0, 10) };
    saveDismissed(dismissed);
    emit("oscola:dismiss", { issue: i });
    render();
  }
  function undismiss(i) {
    delete dismissed[issueKey(i)];
    saveDismissed(dismissed);
    render();
  }

  function render() {
    var counts = { error: 0, warning: 0, info: 0 };
    var dismissedHere = 0;
    state.issues.forEach(function (i) { if (isDismissed(i)) dismissedHere++; else counts[i.severity]++; });
    var flagged = {};
    state.issues.forEach(function (i) { flagged[i.footnote] = true; });
    var showDismissed = $("show-dismissed").checked;

    // Summary
    var summary = $("summary");
    summary.textContent = "";
    summary.tabIndex = -1;
    var h = el("h2", null, "Report for " + state.source);
    summary.appendChild(h);
    var line = el("p", "summary-line");
    var n = state.footnotes.length;
    line.appendChild(document.createTextNode(n + " footnote" + (n === 1 ? "" : "s") + " checked against " + window.OscolaRules.EDITION + ". "));
    ["error", "warning", "info"].forEach(function (s) {
      var b = el("span", "pill " + s, counts[s] + " " + SEVERITY_LABEL[s].toLowerCase() + (counts[s] === 1 ? "" : "s"));
      line.appendChild(b);
      line.appendChild(document.createTextNode(" "));
    });
    if (dismissedHere) {
      line.appendChild(el("span", "pill dismissed", dismissedHere + " marked not a problem"));
    }
    summary.appendChild(line);
    if (!state.issues.length) {
      summary.appendChild(el("p", "all-clear", "No problems found. That doesn’t guarantee every citation is right, so it’s still worth a final read against the OSCOLA guide."));
    }

    // Footnotes
    var show = activeSeverities();
    var showClean = $("show-clean").checked;
    var list = $("footnote-list");
    list.textContent = "";
    var tpl = $("footnote-template");

    state.footnotes.forEach(function (fn) {
      var issues = state.issues
        .filter(function (i) { return i.footnote === fn.number && show[i.severity] && (showDismissed || !isDismissed(i)); })
        .sort(function (a, b) { return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]; });
      if (!issues.length && !showClean) return;

      var node = tpl.content.firstElementChild.cloneNode(true);
      node.setAttribute("data-fn", String(fn.number));
      node.querySelector(".fn-num").textContent = fn.label || String(fn.number);
      renderText(node.querySelector(".fn-text"), fn);
      var ul = node.querySelector(".issues");
      if (!issues.length) {
        node.classList.add("clean");
        ul.appendChild(el("li", "issue none", flagged[fn.number] ? "Nothing at the selected levels." : "No problems found."));
      }
      issues.forEach(function (i) {
        var li = el("li", "issue " + i.severity);
        var top = el("div", "issue-top");
        top.appendChild(el("span", "sev", SEVERITY_LABEL[i.severity]));
        top.appendChild(el("span", "msg", i.message));
        li.appendChild(top);
        var dl = el("dl", "issue-detail");
        dl.appendChild(el("dt", null, "Found"));
        dl.appendChild(el("dd", "found", i.found));
        dl.appendChild(el("dt", null, "Suggested fix"));
        dl.appendChild(el("dd", "fix", i.suggestion));
        dl.appendChild(el("dt", null, "OSCOLA"));
        dl.appendChild(el("dd", "ref", "section " + i.ref));
        li.appendChild(dl);
        var isOff = isDismissed(i);
        if (isOff) li.classList.add("is-dismissed");
        var btn = el("button", "dismiss-btn", isOff ? "Undo: show this again" : "Not a problem");
        btn.type = "button";
        btn.setAttribute("aria-label", (isOff ? "Restore this flag: " : "Mark as not a problem: ") + i.message);
        btn.addEventListener("click", function () { if (isOff) undismiss(i); else dismiss(i); });
        li.appendChild(btn);
        ul.appendChild(li);
      });
      list.appendChild(node);
    });

    if (!list.children.length && state.issues.length) {
      list.appendChild(el("li", "empty", "Nothing to show with the current filters."));
    }
    renderFeedback();
  }

  // ------------------------------------------------ "Too strict?" feedback
  function renderFeedback() {
    var box = $("feedback");
    var entries = Object.keys(dismissed).map(function (k) { return dismissed[k]; });
    box.hidden = !entries.length;
    if (!entries.length) return;
    var byRule = {};
    entries.forEach(function (e) {
      byRule[e.ruleId] = byRule[e.ruleId] || { count: 0, message: e.message };
      byRule[e.ruleId].count++;
    });
    var ul = $("feedback-list");
    ul.textContent = "";
    Object.keys(byRule).sort(function (a, b) { return byRule[b].count - byRule[a].count; }).forEach(function (r) {
      var li = el("li");
      li.appendChild(el("strong", null, byRule[r].count + " × "));
      li.appendChild(document.createTextNode(byRule[r].message + " "));
      li.appendChild(el("span", "rule-id", "(" + r + ")"));
      ul.appendChild(li);
    });
    $("feedback-count").textContent = entries.length + " flag" + (entries.length === 1 ? "" : "s");
  }

  function feedbackText() {
    var entries = Object.keys(dismissed).map(function (k) { return dismissed[k]; });
    var lines = ["OSCOLA checker: flags marked 'not a problem' (" + entries.length + ")", ""];
    entries.forEach(function (e, n) {
      lines.push((n + 1) + ". [" + e.ruleId + ", OSCOLA " + e.ref + "] " + e.message);
      lines.push("   Flagged: " + e.found);
      lines.push("   Footnote: " + e.footnote);
      lines.push("");
    });
    return lines.join("\n");
  }

  $("copy-feedback").addEventListener("click", function () {
    var text = feedbackText();
    var done = function () { $("copy-status").textContent = "Copied. Paste it into a message or a GitHub issue."; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  });
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.className = "visually-hidden";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  $("clear-dismissed").addEventListener("click", function () {
    dismissed = {};
    saveDismissed(dismissed);
    $("copy-status").textContent = "";
    render();
  });

  // Show the footnote text, with italics where we know them.
  function renderText(target, fn) {
    target.textContent = "";
    if (!fn.italics || !fn.italics.length) {
      target.textContent = fn.text;
      return;
    }
    var pos = 0;
    fn.italics.forEach(function (r) {
      if (r[0] > pos) target.appendChild(document.createTextNode(fn.text.slice(pos, r[0])));
      target.appendChild(el("em", null, fn.text.slice(r[0], r[1])));
      pos = r[1];
    });
    if (pos < fn.text.length) target.appendChild(document.createTextNode(fn.text.slice(pos)));
  }

  Array.prototype.forEach.call(document.querySelectorAll(".filters input"), function (cb) {
    cb.addEventListener("change", render);
  });

  // ------------------------------------------------------------- CSV export
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    // Stop spreadsheet apps treating a cell as a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  $("download-csv").addEventListener("click", function () {
    var rows = [["Footnote", "Severity", "Problem", "Found", "Suggested fix", "OSCOLA section", "Footnote text", "Marked not a problem"]];
    var byNum = {};
    state.footnotes.forEach(function (f) { byNum[f.number] = f; });
    state.issues.forEach(function (i) {
      var f = byNum[i.footnote];
      rows.push([f && f.label ? f.label : i.footnote, SEVERITY_LABEL[i.severity], i.message, i.found, i.suggestion, i.ref, f ? f.text : "", isDismissed(i) ? "yes" : ""]);
    });
    var csv = "\ufeff" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    var a = document.createElement("a");
    a.href = url;
    a.download = "oscola-report.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
})();
