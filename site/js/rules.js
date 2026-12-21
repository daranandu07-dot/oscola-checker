/*
 * OSCOLA footnote checker: rules engine.
 *
 * Checks footnote text against formatting rules from OSCOLA, 5th edition
 * (Faculty of Law, University of Oxford, 2026). Every rule cites the section
 * of the guide it comes from, so a user can look the rule up.
 *
 * This file has no dependencies and never touches the DOM, so it runs both
 * in the browser and in Node (for the test suite).
 *
 * Input:  [{ number: 1, text: "…", italics: [[start, end], …] | null }]
 *         italics is only known for .docx uploads; pasted text has none.
 * Output: [{ footnote, ruleId, severity, message, found, suggestion, ref }]
 *         severity is "error" (clearly against OSCOLA), "warning" (probably
 *         wrong, check it) or "info" (worth a look).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.OscolaRules = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var EDITION = "OSCOLA 5th edn (2026)";

  // Law report series and journals that use the YEAR to identify the volume,
  // so the year goes in [square brackets] (OSCOLA 2.1.1, 3.3).
  var YEAR_SERIES = [
    "AC", "QB", "KB", "Ch", "Fam", "WLR", "All ER", "All ER \\(Comm\\)",
    "Lloyd's Rep", "Lloyd’s Rep", "ICR", "IRLR", "BCLC", "Bus LR", "FLR",
    "PL", "Crim LR", "JBL", "LMCLQ", "Conv", "EHRLR"
  ];
  // Series and journals with their own volume numbers, so the year goes in
  // (round brackets) (OSCOLA 2.1.1, 3.3).
  var VOLUME_SERIES = [
    // (Cr App R, HLR and P & CR are left out: they switched to year-based
    // volumes around 2000, so either bracket can be right.)
    "LQR", "MLR", "CLJ", "OJLS", "LS", "ILJ", "CLP", "BMLR",
    "CCL Rep", "EHRR", "ICLQ", "Harv L Rev", "Yale LJ"
  ];
  // Law Reports series used for the "missing court identifier" check.
  var LAW_REPORT_SERIES = ["AC", "QB", "KB", "Ch", "Fam", "WLR", "All ER", "Lloyd's Rep", "Lloyd’s Rep"];

  var MNC_COURTS = "UKSC|UKHL|UKPC|EWCA\\s+Civ|EWCA\\s+Crim|EWHC|EWFC|EWCOP|UKUT|UKFTT|UKEAT|CSIH|CSOH|HCJAC|NICA|NIQB|NICh|NIFam";
  // A medium neutral citation, with an optional High Court division after it.
  var MNC_RE = new RegExp(
    "([\\[(])(\\d{4})([\\])])\\s+(" + MNC_COURTS + ")\\s+(\\d+)(\\s*\\((?:Admin|Ch|QB|KB|Fam|Comm|TCC|Pat|IPEC|Costs|Admlty|SCCO|Mercantile)\\))?",
    "g"
  );

  var PUBLISHERS = "OUP|CUP|Oxford University Press|Cambridge University Press|Hart(?: Publishing)?|Sweet (?:&|and) Maxwell|Routledge|Bloomsbury|Palgrave(?: Macmillan)?|LexisNexis|Butterworths|Edward Elgar|Pearson|Clarendon(?: Press)?|Penguin|Kluwer|Springer|Federation Press|LBC|Thomson Reuters|Wildy|Intersentia|Elgar";

  function seriesAlt(list) {
    return list.map(function (s) { return s.replace(/ /g, "\\s+"); }).join("|");
  }

  var SQUARE_YEAR_WRONG = new RegExp("\\((\\d{4})\\)(\\s+\\d+)?\\s+(" + seriesAlt(YEAR_SERIES) + ")(?=\\s+\\d)", "g");
  var ROUND_YEAR_WRONG = new RegExp("\\[(\\d{4})\\]\\s+(\\d+)\\s+(" + seriesAlt(VOLUME_SERIES) + ")(?=\\s+\\d)", "g");
  var LAW_REPORT_RE = new RegExp("([\\[(])(\\d{4})([\\])])\\s+(?:\\d+\\s+)?(" + seriesAlt(LAW_REPORT_SERIES) + ")\\s+(\\d+)", "g");

  // ---------------------------------------------------------------- helpers

  function eachMatch(re, text, fn) {
    re.lastIndex = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      fn(m);
      if (m[0].length === 0) re.lastIndex++;
    }
  }

  // Split a footnote into citations. OSCOLA separates citations in a single
  // footnote with semicolons (1.1). Keeps the offset of each piece.
  function segments(text) {
    var out = [];
    var start = 0;
    for (var i = 0; i <= text.length; i++) {
      if (i === text.length || text[i] === ";") {
        out.push({ text: text.slice(start, i), offset: start });
        start = i + 1;
      }
    }
    return out;
  }

  function looksLikeCase(seg) {
    return /\s(?:v|v\.|vs\.?)\s/.test(seg) || /^\s*(?:Re|In re|R \()\b/.test(seg) || /\bex p(?:arte)?\b/.test(seg);
  }

  function inItalics(italics, start, end) {
    if (!italics) return null; // unknown
    for (var i = 0; i < italics.length; i++) {
      if (italics[i][0] <= start && italics[i][1] >= end) return true;
    }
    return false;
  }

  function overlapsItalics(italics, start, end) {
    if (!italics) return null;
    for (var i = 0; i < italics.length; i++) {
      if (italics[i][0] < end && italics[i][1] > start) return true;
    }
    return false;
  }

  // Best guess at a short form for the first source in a footnote: the first
  // party's name for a case, the author's surname for secondary sources, the
  // Act's title for legislation. Returns null if unsure.
  function guessShortForm(text) {
    var t = text.replace(/^(?:See(?: also)?|cf|eg|ie)\s+/, "");
    var c = /^(?:R\s+\(([^)]+)\)|([A-Z][^;,]*?))\s+v\s/.exec(t);
    if (c) return (c[1] || c[2]).replace(/^(?:The|A)\s+/, "").trim();
    var re = /^(Re\s+[A-Z][^\[(;,]*?)\s*[\[(]\d{4}/.exec(t);
    if (re) return re[1].trim();
    var act = /^([A-Z][^,;]*?\b(?:Act|Regulations|Order)\s+\d{4})/.exec(t);
    if (act) return act[1];
    var author = /^((?:[A-Z][A-Za-z’'\-]*\.?\s+){1,3}([A-Z][A-Za-z’'\-]+))(?:\s+and\s+[^,]+)?,\s/.exec(t);
    if (author) return author[2];
    return null;
  }

  // ------------------------------------------------------------------ rules
  // Each rule: function (fn, ctx, report). fn = { number, text, italics }.
  // ctx = { all: [footnotes], index: position of fn }.

  var RULES = [];

  function rule(id, f) { RULES.push({ id: id, run: f }); }

  // 1.2.1 and 1.2.3: ibid is no longer used in OSCOLA 5th edn.
  rule("no-ibid", function (fn, ctx, report) {
    eachMatch(/\bibid\b\.?(?:,?\s*(?:at\s+)?((?:\[\d+\](?:\s*[–-]\s*\[\d+\])?|paras?\s+[\d.]+|(?:s|ss|reg|regs|art|arts|sch|para|r)\s+\d+[\w()]*|\d+(?:\s*[–-]\s*\d+)?)))?/gi, fn.text, function (m) {
      var target = null;
      var shortForm = null;
      var back = ctx.index - 1;
      // A chain of ibids all point back to the same source.
      while (back > 0 && /^\s*ibid\b/i.test(ctx.all[back].text)) back--;
      var prev = back >= 0 ? ctx.all[back] : null;
      if (prev && /^\s*ibid\b/i.test(prev.text)) prev = null;
      if (prev) {
        var sub = /^(?:See(?: also)?\s+|cf\s+|eg\s+)?(.+?)\s+\(n\s+(\d+)\)/.exec(prev.text);
        if (sub) {
          // Previous footnote was itself a short form: reuse it.
          shortForm = sub[1];
          target = sub[2];
        } else {
          target = String(prev.number);
          shortForm = guessShortForm(prev.text);
        }
      }
      var pin = m[1] ? " " + m[1].replace(/^at\s+/, "") : "";
      var suggestion = target
        ? (shortForm && /\b(?:Act|Regulations|Order)\s+\d{4}$/.test(shortForm)
            ? "Repeat the legislation: ‘" + shortForm + (pin ? "," + pin : "") + "’ (or define a short form such as an acronym in the first citation)."
            : shortForm
            ? "‘" + shortForm + " (n " + target + ")" + pin + "’, assuming ‘ibid’ refers to the source in footnote " + prev.number + "."
            : "Use a short form of the source and a cross-reference, eg ‘Smith (n " + target + ")" + pin + "’.")
        : "Use a short form of the source with a cross-reference to the footnote holding the full citation, eg ‘Smith (n 3) 45’.";
      report({
        ruleId: "no-ibid",
        severity: "error",
        message: "OSCOLA 5th edn no longer uses ‘ibid’. Give a short form and a cross-reference instead.",
        found: m[0],
        suggestion: suggestion,
        ref: "1.2.1, 1.2.3"
      });
    });
  });

  // 1.2.3: other Latin 'gadgets'.
  rule("latin-gadgets", function (fn, ctx, report) {
    var patterns = [
      [/\b(supra|infra)\b/gi, null],
      [/\bop\.?\s*cit\b\.?/gi, null],
      [/\bloc\.?\s*cit\b\.?/gi, null],
      [/\bante,?\s+(?:n|note|at)\b/gi, null],
      [/(?:^|;\s*)(contra)\b(?!\s+(?:proferentem|bonos|legem))/gi, null],
      [/^\s*(Id\.?)\s/g, null]
    ];
    patterns.forEach(function (p) {
      eachMatch(p[0], fn.text, function (m) {
        report({
          ruleId: "latin-gadgets",
          severity: "warning",
          message: "Avoid Latin ‘gadgets’ such as supra, infra, op cit, loc cit, id, ante and contra. Only ‘eg’, ‘ie’ and ‘cf’ are allowed.",
          found: m[0].replace(/^;\s*/, "").trim(),
          suggestion: "Use a short form with a cross-reference such as ‘(n 4)’, or a cross-reference such as ‘See n 4’.",
          ref: "1.2.3"
        });
      });
    });
  });

  // 1.2.2: vague cross-references.
  rule("vague-cross-reference", function (fn, ctx, report) {
    eachMatch(/\b(?:see\s+(?:above|below)|(?:n|note|fn)\s+(?:above|below)|\((?:above|below)\))/gi, fn.text, function (m) {
      report({
        ruleId: "vague-cross-reference",
        severity: "warning",
        message: "Cross-references like ‘see above’ don’t tell the reader where to look.",
        found: m[0],
        suggestion: "Point to the exact place, eg ‘See n 12’ or ‘See text to n 10’.",
        ref: "1.2.2"
      });
    });
    eachMatch(/\((?:note|fn|footnote)\.?\s*(\d+)\)/gi, fn.text, function (m) {
      report({
        ruleId: "vague-cross-reference",
        severity: "error",
        message: "Cross-citations use ‘n’ for the footnote number.",
        found: m[0],
        suggestion: "(n " + m[1] + ")",
        ref: "1.2.1"
      });
    });
  });

  // 1.2.1: cross-citations must point back to an earlier footnote.
  rule("cross-citation-target", function (fn, ctx, report) {
    eachMatch(/\(n\s+(\d+)\)/g, fn.text, function (m) {
      var n = parseInt(m[1], 10);
      if (n >= fn.number) {
        report({
          ruleId: "cross-citation-target",
          severity: "error",
          message: "This cross-citation points to footnote " + n + ", which is not earlier than this footnote.",
          found: m[0],
          suggestion: "Point to the earlier footnote that holds the full citation.",
          ref: "1.2.1"
        });
      } else {
        var exists = ctx.all.some(function (f) { return f.number === n; });
        if (ctx.all.length > 1 && !exists) {
          report({
            ruleId: "cross-citation-target",
            severity: "warning",
            message: "There is no footnote " + n + " in what was checked.",
            found: m[0],
            suggestion: "Check the footnote number.",
            ref: "1.2.1"
          });
        }
      }
    });
  });

  // 1.1: footnotes close with a full stop.
  rule("footnote-full-stop", function (fn, ctx, report) {
    var t = fn.text.replace(/\s+$/, "");
    if (!t) return;
    if (/\.\.$/.test(t) && !/\.\.\.$/.test(t)) {
      report({
        ruleId: "footnote-full-stop",
        severity: "warning",
        message: "The footnote ends with two full stops.",
        found: t.slice(-12),
        suggestion: "End with a single full stop.",
        ref: "1.1"
      });
    } else if (!/[.?!]["”’)\]]*$/.test(t)) {
      report({
        ruleId: "footnote-full-stop",
        severity: "warning",
        message: "Close every footnote with a full stop (or a question or exclamation mark).",
        found: "…" + t.slice(-20),
        suggestion: "Add a full stop at the end.",
        ref: "1.1"
      });
    }
  });

  // 1.3.1 and 2.1.1: no full stops in abbreviations or initials.
  rule("abbreviation-full-stops", function (fn, ctx, report) {
    var text = fn.text;
    var seen = {};
    function add(found, fix, what) {
      var key = found + "|" + fix;
      if (seen[key]) return;
      seen[key] = true;
      report({
        ruleId: "abbreviation-full-stops",
        severity: "error",
        message: "OSCOLA uses no full stops in " + what + ".",
        found: found,
        suggestion: fix,
        ref: "1.3.1"
      });
    }
    // Dotted capitals: A.C., W.L.R., U.K.H.L., J.G.
    eachMatch(/\b(?:[A-Z]\.){2,}(?:[A-Z](?![a-z]))?/g, text, function (m) {
      add(m[0], m[0].replace(/\./g, ""), "abbreviations or initials");
    });
    // All E.R. style
    eachMatch(/\bAll\s+E\.R\.?/g, text, function (m) { add(m[0], "All ER", "law report abbreviations"); });
    // Single initial before a surname: "J. Smith", "A. Burrows"
    eachMatch(/(?:^|[\s(,;])([A-Z])\.\s+(?=[A-Z][a-z]{2,})/g, text, function (m) {
      add(m[1] + ".", m[1], "authors’ initials");
    });
    // v. and vs
    eachMatch(/\s(v\.|vs\.?|versus)\s/g, text, function (m) { add(m[1], "v", "case names (write ‘v’)"); });
    // Common abbreviations with a stop
    var simple = [
      [/\bss\.(?=\s*\d)/g, "ss"], [/\bs\.(?=\s*\d)/g, "s"], [/\bparas\.(?=\s*\d)/g, "paras"],
      [/\bpara\.(?=\s*\d)/g, "para"], [/\bregs?\.(?=\s*\d)/gi, null], [/\barts?\.(?=\s*\d)/gi, null],
      [/\bsch\.(?=\s*\d)/gi, "sch"], [/\bpt\.(?=\s*\d)/g, "pt"], [/\bch\.(?=\s*\d)/g, "ch"],
      [/\bvol\.(?=\s*\d)/gi, "vol"], [/\bNo\.(?=\s*\d)/g, "No"], [/\bnn?\.(?=\s*\d)/g, null],
      [/\bedn\./g, "edn"], [/\(eds?\.\)/g, null], [/\btr\.\)/g, "tr)"],
      [/\bLtd\.(?!\s*$)/g, "Ltd"], [/\bplc\.(?!\s*$)/g, "plc"], [/\bCo\.(?=\s*(?:Ltd|v\b|\[|\())/g, "Co"],
      [/\bex\s+p\.(?=\s)/g, "ex p"], [/\bJJ?\.(?=\s+(?:at|in|said)\b)/g, null]
    ];
    simple.forEach(function (p) {
      eachMatch(p[0], text, function (m) {
        add(m[0], p[1] || m[0].replace(/\./g, ""), "abbreviations");
      });
    });
  });

  // 1.1.5: indicators are lower case (except 'See also') with no punctuation.
  rule("indicators", function (fn, ctx, report) {
    eachMatch(/(^|;\s*|\.\s+)(e\.\s?g\.?|i\.\s?e\.?|E\.\s?g\.?|I\.\s?e\.?|Eg|Ie|Cf\.?|cf\.|(?:eg|ie|cf),)(?=\s)/g, fn.text, function (m) {
      var raw = m[2];
      var fix = raw.toLowerCase().replace(/[.,\s]/g, "");
      report({
        ruleId: "indicators",
        severity: "error",
        message: "Indicators such as ‘eg’, ‘ie’ and ‘cf’ are lower case, not italicised, and take no punctuation.",
        found: raw,
        suggestion: fix,
        ref: "1.1.5"
      });
    });
    // Mid-sentence e.g. / i.e. (not caught above)
    eachMatch(/(?:[^;.\s]\s+)(e\.g\.?|i\.e\.?)(?=[\s,])/g, fn.text, function (m) {
      report({
        ruleId: "indicators",
        severity: "error",
        message: "Write ‘eg’ and ‘ie’ without full stops.",
        found: m[1],
        suggestion: m[1].replace(/\./g, ""),
        ref: "1.1.5"
      });
    });
  });

  // 2.1.1 and 3.3: square or round brackets around the year.
  rule("year-brackets", function (fn, ctx, report) {
    eachMatch(SQUARE_YEAR_WRONG, fn.text, function (m) {
      var vol = m[2] || "";
      report({
        ruleId: "year-brackets",
        severity: "error",
        message: "‘" + m[3] + "’ uses the year to identify the volume, so the year goes in square brackets.",
        found: m[0],
        suggestion: "[" + m[1] + "]" + vol + " " + m[3],
        ref: "2.1.1, 3.3"
      });
    });
    eachMatch(ROUND_YEAR_WRONG, fn.text, function (m) {
      report({
        ruleId: "year-brackets",
        severity: "error",
        message: "‘" + m[3] + "’ has its own volume numbers, so the year goes in round brackets.",
        found: m[0],
        suggestion: "(" + m[1] + ") " + m[2] + " " + m[3],
        ref: "2.1.1, 3.3"
      });
    });
  });

  // 2.1.3: medium neutral citations.
  rule("neutral-citation", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(MNC_RE, text, function (m) {
      var year = parseInt(m[2], 10);
      var court = m[4].replace(/\s+/g, " ");
      var whole = m[0];
      if (m[1] === "(" || m[3] === ")") {
        report({
          ruleId: "neutral-citation",
          severity: "error",
          message: "The year in a medium neutral citation always goes in square brackets.",
          found: whole,
          suggestion: whole.replace(/^[\[(](\d{4})[\])]/, "[$1]"),
          ref: "2.1.3"
        });
      }
      var start = { UKHL: 2001, UKPC: 2001, "EWCA Civ": 2001, "EWCA Crim": 2001, EWHC: 2001, UKSC: 2009 }[court];
      if (start && year < start) {
        report({
          ruleId: "neutral-citation",
          severity: "error",
          message: "Medium neutral citations did not exist for " + court + " judgments in " + year + ". OSCOLA says never to use citations made up retrospectively for older cases.",
          found: whole,
          suggestion: "Cite the best law report instead, with a court identifier, eg ‘[1932] AC 562 (HL)’.",
          ref: "1.1.1, 2.1.3"
        });
      } else if (court === "EWHC" && year === 2001 && m[6] && !/Admin/.test(m[6])) {
        report({
          ruleId: "neutral-citation",
          severity: "warning",
          message: "In 2001 only the Administrative Court issued medium neutral citations. Other High Court divisions started in 2002.",
          found: whole,
          suggestion: "Check this citation against the judgment.",
          ref: "2.1.3"
        });
      }
      if (court === "UKHL" && year > 2009) {
        report({
          ruleId: "neutral-citation",
          severity: "error",
          message: "The House of Lords stopped sitting judicially in 2009. Later appeals are UKSC.",
          found: whole,
          suggestion: whole.replace("UKHL", "UKSC"),
          ref: "2.1.3"
        });
      }
      if (court === "EWHC" && !m[6]) {
        report({
          ruleId: "neutral-citation",
          severity: "warning",
          message: "High Court medium neutral citations include the division in brackets after the number.",
          found: whole,
          suggestion: whole + " (Ch) or (KB), (Admin), (Fam) etc",
          ref: "2.1.3"
        });
      }
      // Missing comma between the MNC and the report citation.
      var after = text.slice(m.index + whole.length);
      var gap = /^\s+([\[(]\d{4}[\])])/.exec(after);
      if (gap) {
        report({
          ruleId: "neutral-citation",
          severity: "error",
          message: "Put a comma between the medium neutral citation and the law report citation.",
          found: whole + " " + gap[1],
          suggestion: whole + ", " + gap[1],
          ref: "2.1.1, 2.1.3"
        });
      }
    });
  });

  // 2.1.5: court identifiers for cases without a medium neutral citation.
  rule("court-identifier", function (fn, ctx, report) {
    segments(fn.text).forEach(function (seg) {
      if (!looksLikeCase(seg.text)) return;
      MNC_RE.lastIndex = 0;
      var hasMnc = MNC_RE.test(seg.text);
      MNC_RE.lastIndex = 0;
      if (hasMnc) return;
      eachMatch(LAW_REPORT_RE, seg.text, function (m) {
        var year = parseInt(m[2], 10);
        if (year < 1865) return;
        // A report preceded by a comma and an earlier year is most likely the
        // second half of a (mistyped) neutral citation, so don't flag it.
        var before = seg.text.slice(0, m.index);
        if (/[\[(]\d{4}[\])][^\[(]*,\s*$/.test(before)) return;
        var after = seg.text.slice(m.index + m[0].length);
        if (/^\s*\(/.test(after)) {
          var id = /^\s*\((QB|KB|Ch)\)/.exec(after);
          if (id) {
            var fix = { QB: "QBD", KB: "KBD", Ch: "Ch D" }[id[1]];
            report({
              ruleId: "court-identifier",
              severity: "warning",
              message: "For a case with no medium neutral citation, OSCOLA 5th edn uses ‘" + fix + "’ as the High Court court identifier. ‘(" + id[1] + ")’ belongs after an EWHC neutral citation.",
              found: m[0] + " (" + id[1] + ")",
              suggestion: m[0] + " (" + fix + ")",
              ref: "2.1.5"
            });
          }
          return;
        }
        report({
          ruleId: "court-identifier",
          severity: "warning",
          message: "A case with no medium neutral citation needs a court identifier in brackets after the first page, eg (HL), (PC), (CA), (KBD), (QBD), (Ch D) or (Fam).",
          found: m[0],
          suggestion: m[0] + " (HL)  ← use the right court",
          ref: "2.1.5"
        });
      });
    });
  });

  // 2.1.6 and 3.1.3: pinpoints.
  rule("pinpoints", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/(?:,\s*|\s)at\s+(?:pp?\.?\s*)?(\[?\d+\]?(?:\s*[–-]\s*\[?\d+\]?)?)/g, text, function (m) {
      report({
        ruleId: "pinpoints",
        severity: "error",
        message: "OSCOLA pinpoints don’t use ‘at’.",
        found: m[0].trim(),
        suggestion: m[1],
        ref: "2.1.6, 3.1.3"
      });
    });
    eachMatch(/(?:^|[\s,(])(pp?\.?\s*)(\d+(?:\s*[–-]\s*\d+)?)\b/g, text, function (m) {
      // "ex p Smith" is not a page reference
      var before = text.slice(Math.max(0, m.index - 3), m.index + 1);
      if (/ex\s?$/.test(before)) return;
      report({
        ruleId: "pinpoints",
        severity: "error",
        message: "Page numbers stand alone, without ‘p’ or ‘pp’.",
        found: (m[1] + m[2]).trim(),
        suggestion: m[2],
        ref: "3.1.3"
      });
    });
    // Paragraph pinpoints in judgments go in square brackets.
    segments(text).forEach(function (seg) {
      if (!looksLikeCase(seg.text)) return;
      if (new RegExp("\\((?:[^()]*\\s)?(?:" + PUBLISHERS + ")\\s+\\d{4}\\)").test(seg.text)) return; // a book
      if (/Opinion of AG/.test(seg.text)) return; // AG opinions use 'point' (eu-law rule)
      eachMatch(/\bparas?\.?\s+(\d+)(?:\s*[–-]\s*(\d+))?/g, seg.text, function (m) {
        var fix = "[" + m[1] + "]" + (m[2] ? "–[" + m[2] + "]" : "");
        report({
          ruleId: "pinpoints",
          severity: "warning",
          message: "Pinpoint a paragraph of a judgment with the number in square brackets, not ‘para’.",
          found: m[0],
          suggestion: fix,
          ref: "2.1.6"
        });
      });
    });
    // Subsequent citation with no pinpoint.
    eachMatch(/\(n\s+\d+\)(?!\s*(?:\[|\d|paras?\s|ch\s|pt\s|art\s|s\s|ss\s|fn\s))/g, text, function (m) {
      report({
        ruleId: "pinpoints",
        severity: "info",
        message: "This cross-citation has no pinpoint. If you mean a particular page or paragraph, add it.",
        found: m[0],
        suggestion: m[0] + " 45  (page) or " + m[0] + " [45]  (paragraph of a judgment)",
        ref: "1.2.1, 2.1.6"
      });
    });
  });

  // 1.3.2: ranges.
  rule("ranges", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/\[(\d+)\]\s*[–-]\s*\[(\d+)\]/g, text, function (m) {
      var a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (b < a) {
        report({
          ruleId: "ranges",
          severity: "error",
          message: "Ranges of paragraph numbers are never shortened.",
          found: m[0],
          suggestion: "[" + m[1] + "]–[" + m[1].slice(0, m[1].length - m[2].length) + m[2] + "]",
          ref: "1.3.2"
        });
      }
    });
    eachMatch(/(?:^|[\s,])(\d{2,4})\s*[–-]\s*(\d)(?!\d)/g, text, function (m) {
      report({
        ruleId: "ranges",
        severity: "info",
        message: "Always give at least two digits for the final number in a range.",
        found: m[1] + "–" + m[2],
        suggestion: m[1] + "–" + m[1].slice(-2, -1) + m[2],
        ref: "1.3.2"
      });
    });
    eachMatch(/(?:^|[\s,\]])(\d+)\s*[–-]\s*(0\d+)\b/g, text, function (m) {
      report({
        ruleId: "ranges",
        severity: "info",
        message: "If the final number would start with 0, give an extra digit.",
        found: m[1] + "–" + m[2],
        suggestion: m[1] + "–" + m[1].slice(0, m[1].length - m[2].length - 1) + m[1].charAt(m[1].length - m[2].length - 1) + m[2],
        ref: "1.3.2"
      });
    });
    eachMatch(/(?:\s|\])(\[?\d+\]?)-(\[?\d+\]?)(?=[\s,.;]|$)/g, text, function (m) {
      report({
        ruleId: "ranges",
        severity: "info",
        message: "Ranges use an en dash (–), not a hyphen.",
        found: m[1] + "-" + m[2],
        suggestion: m[1] + "–" + m[2],
        ref: "1.3.2, 2.1.6"
      });
    });
  });

  // 2.1.2: case names.
  rule("case-names", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/\bex\s+parte\b/gi, text, function (m) {
      report({ ruleId: "case-names", severity: "error", message: "Abbreviate ‘ex parte’ to ‘ex p’.", found: m[0], suggestion: "ex p", ref: "2.1.2" });
    });
    eachMatch(/\b(?:In\s+re|In\s+the\s+matter\s+of(?:\s+the)?|Re:)\s/g, text, function (m) {
      report({ ruleId: "case-names", severity: "error", message: "Use ‘Re’ rather than ‘In re’ or ‘In the matter of’.", found: m[0].trim(), suggestion: "Re", ref: "2.1.2" });
    });
    eachMatch(/\s(and\s+(?:another|anor|ors)|&\s*(?:anor|ors)|and\s+others(?=\s+v\s|\s*[\[(]\d{4}))\b/gi, text, function (m) {
      report({ ruleId: "case-names", severity: "error", message: "Don’t include ‘and another’, ‘and others’ or similar in case names. Name only the first claimant and first defendant.", found: m[1], suggestion: "Delete it.", ref: "2.1.2" });
    });
    eachMatch(/\b(Regina|The Queen|The King|Rex)\s+v\s/g, text, function (m) {
      report({ ruleId: "case-names", severity: "warning", message: "The Crown is abbreviated to ‘R’ in case names.", found: m[0].trim(), suggestion: "R v", ref: "2.1.2" });
    });
  });

  // 2.4.1 and 2.4.2: statutes.
  rule("statutes", function (fn, ctx, report) {
    var text = fn.text;
    var LEG = "(?:Act|Regulations|Order|Rules|Measure)";
    eachMatch(new RegExp("\\b" + LEG + ",\\s+(\\d{4})\\b", "g"), text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "No comma between the short title and the year.", found: m[0], suggestion: m[0].replace(",", ""), ref: "2.4.1" });
    });
    eachMatch(new RegExp("\\b" + LEG + "\\s+(\\d{4})\\s+(section|sections|s|ss|sch|schs|pt|pts|reg|regs|art|arts|r|rr|para|paras)\\s+(?=\\d)", "g"), text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "In footnotes, put a comma after the year before the provision.", found: m[0].trim(), suggestion: m[0].trim().replace(/(\d{4})\s+/, "$1, "), ref: "2.4.2" });
    });
    var words = [
      [/\b(sections)\s+(?=\d)/g, "ss"], [/\b(section)\s+(?=\d)/g, "s"],
      [/\b(subsections?)\s+(?=\()/gi, "sub-s"],
      [/\b(Schedules?|Sch)\.?\s+(?=\d)/g, "sch"],
      [/\b(regulations?)\s+(?=\d)/g, "reg"],
      [/\b(paragraphs?)\s+(?=\d)/g, "para"],
      [/\b(Article|Art)\.?\s+(?=\d)/g, "art"]
    ];
    words.forEach(function (w) {
      eachMatch(w[0], text, function (m) {
        // Text at the start of a sentence ("Section 5 of the Act provides…") is prose, not a citation.
        var before = text.slice(0, m.index).replace(/\s+$/, "");
        if (/^[A-Z]/.test(m[1]) && (before === "" || /[.?!]$/.test(before)) && !/^(Sch|Art)$/.test(m[1])) return;
        var plural = /s$/.test(m[1]) && w[1] !== "ss";
        var fix = w[1] + (plural && w[1] !== "sub-s" ? "s" : (plural ? "s" : ""));
        report({ ruleId: "statutes", severity: "error", message: "In footnotes, abbreviate parts of legislation: s/ss, sub-s, sch, pt, reg, para, art.", found: m[0].trim(), suggestion: fix, ref: "2.4.2, 2.5.2" });
      });
    });
    eachMatch(/\b(s|ss)(\d+)/g, text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "Put a space between the abbreviation and the number.", found: m[0], suggestion: m[1] + " " + m[2], ref: "2.4.2" });
    });
    eachMatch(/,\s+(S|Ss|SS|Pt|Para|Reg)\s+(?=\d)/g, text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "In footnotes, abbreviations of parts of legislation are lower case.", found: m[1], suggestion: m[1].toLowerCase(), ref: "2.4.2" });
    });
    // Statutory instruments
    eachMatch(/\bSI\s+(\d{4})\s+No\.?\s*(\d+)/g, text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "Give the SI number as year/number.", found: m[0], suggestion: "SI " + m[1] + "/" + m[2], ref: "2.5.1" });
    });
    eachMatch(/\bSI\s+No\.?\s*(\d+)\s+of\s+(\d{4})/g, text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "Give the SI number as year/number.", found: m[0], suggestion: "SI " + m[2] + "/" + m[1], ref: "2.5.1" });
    });
    eachMatch(/\b(Regulations|Order|Rules)\s+(\d{4})\s+(SI\s+\d{4}\/\d+)/g, text, function (m) {
      report({ ruleId: "statutes", severity: "error", message: "Put a comma between the year and the SI number.", found: m[0], suggestion: m[1] + " " + m[2] + ", " + m[3], ref: "2.5.1" });
    });
  });

  // 3.1.1, 3.1.2, 3.2.1, 3.3: books and articles.
  rule("secondary-sources", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/\bet\s+al\b\.?/g, text, function (m) {
      report({ ruleId: "secondary-sources", severity: "error", message: "For more than three authors, give the first author followed by ‘and others’.", found: m[0], suggestion: "and others", ref: "3.1.1" });
    });
    eachMatch(/\b(\d+(?:st|nd|rd|th))\s+(ed\b\.?|edition\b|Ed\b\.?|Edition\b)/g, text, function (m) {
      report({ ruleId: "secondary-sources", severity: "error", message: "Write the edition as ‘2nd edn’.", found: m[0], suggestion: m[1] + " edn", ref: "3.2.1" });
    });
    eachMatch(new RegExp("\\(([^()]*?(?:" + PUBLISHERS + ")),\\s*(\\d{4})\\)", "g"), text, function (m) {
      report({ ruleId: "secondary-sources", severity: "error", message: "No punctuation between the publisher and the year.", found: m[0], suggestion: "(" + m[1] + " " + m[2] + ")", ref: "3.2.1" });
    });
    eachMatch(new RegExp("\\((?:[^()]*,\\s*)?([A-Z][A-Za-z ]+):\\s*(" + PUBLISHERS + ")", "g"), text, function (m) {
      report({ ruleId: "secondary-sources", severity: "info", message: "The place of publication doesn’t need to be given.", found: m[1] + ": " + m[2], suggestion: m[2], ref: "3.2.1" });
    });
    eachMatch(/\b(Oxford|Cambridge) University Press\b/g, text, function (m) {
      report({ ruleId: "secondary-sources", severity: "info", message: "OSCOLA abbreviates this publisher.", found: m[0], suggestion: m[1] === "Oxford" ? "OUP" : "CUP", ref: "3.2.1, 5.2" });
    });
    // Article titles go in single inverted commas.
    eachMatch(/(?:^|,\s*)(["“])([^"“”]{3,}?)(["”])\s*(?=[\[(]\d{4}[\])]|in\s)/g, text, function (m) {
      report({ ruleId: "secondary-sources", severity: "error", message: "Article titles go in single inverted commas, not double quotation marks.", found: m[1] + m[2] + m[3], suggestion: "‘" + m[2] + "’", ref: "3.1.2, 3.3" });
    });
  });

  // 3.7.1: websites.
  rule("websites", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/(<)?(https?:\/\/[^\s>]+)(>)?/g, text, function (m) {
      var url = m[2].replace(/[.,;]+$/, "");
      var persistent = /perma\.cc|doi\.org/i.test(url);
      if (!m[1] || !m[3]) {
        report({ ruleId: "websites", severity: "warning", message: "Put web addresses in angled brackets.", found: url, suggestion: "<" + url + ">", ref: "3.7.1" });
      }
      var after = text.slice(m.index + m[0].length);
      var accessed = /^\s*,?\s*\(?\s*(?:last\s+)?accessed\b/i.test(after);
      if (!persistent && !accessed) {
        report({ ruleId: "websites", severity: "warning", message: "Without a persistent link (such as Perma.cc or a DOI), give the date you accessed the page.", found: url, suggestion: "<" + url + "> accessed 21 July 2026  (or use a Perma.cc link)", ref: "3.7.1" });
      }
      if (persistent && accessed) {
        report({ ruleId: "websites", severity: "info", message: "With a persistent link or DOI, the access date isn’t needed.", found: "accessed …", suggestion: "Delete the access date.", ref: "3.7.1" });
      }
    });
    eachMatch(/\(\s*(?:last\s+)?accessed[^)]*\)|\b[Ll]ast\s+accessed\b|\b[Aa]ccessed(?:\s+on)?:?\s+\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}|\bAccessed\b|\baccessed\s+on\b/g, text, function (m) {
      report({ ruleId: "websites", severity: "warning", message: "Write the access date as ‘accessed 21 July 2026’, with no brackets or extra words.", found: m[0], suggestion: "accessed [day] [month in words] [year]", ref: "3.7.1" });
    });
  });

  // 4.4.2: EU cases in OSCOLA 5th edn use an ECLI rather than a report.
  rule("eu-cases", function (fn, ctx, report) {
    eachMatch(/\[\d{4}\]\s+ECR\s+[I]{1,2}-?\s*\d+/g, fn.text, function (m) {
      if (/EU:C:\d{4}:\d+/.test(fn.text)) return;
      report({ ruleId: "eu-cases", severity: "info", message: "OSCOLA 5th edn cites EU court decisions with a European Case Law Identifier (ECLI) rather than a report.", found: m[0], suggestion: "eg ‘Case C-403/03 Schempp v Finanzamt EU:C:2005:446’", ref: "4.4.2" });
    });
  });

  // ------------------------------------------------------ Stage 2 rules

  var JOURNALS = "LQR|MLR|CLJ|OJLS|LS|ILJ|CLP|PL|Crim LR|JBL|LMCLQ|Conv|EHRLR|ICLQ|Harv L Rev|Yale LJ|LEG|Can Bar Rev";
  var JOURNAL_FULL = [
    ["Law Quarterly Review", "LQR"], ["Modern Law Review", "MLR"], ["Cambridge Law Journal", "CLJ"],
    ["Oxford Journal of Legal Studies", "OJLS"], ["Criminal Law Review", "Crim LR"], ["Public Law", "PL"],
    ["Industrial Law Journal", "ILJ"], ["Current Legal Problems", "CLP"], ["Journal of Business Law", "JBL"],
    ["Lloyd's Maritime and Commercial Law Quarterly", "LMCLQ"], ["International and Comparative Law Quarterly", "ICLQ"],
    ["European Human Rights Law Review", "EHRLR"], ["Legal Studies", "LS"], ["Harvard Law Review", "Harv L Rev"],
    ["Yale Law Journal", "Yale LJ"]
  ];
  var MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";

  // 4.4.1, 4.4.2, 4.4.4: EU and ECHR materials.
  rule("eu-law", function (fn, ctx, report) {
    var text = fn.text;
    // OJ references: 'OJ L192/27' — space after OJ, none after the series letter.
    eachMatch(/\bOJ\s*([LCS])\s+(\d+)\s*\/\s*(\d+)|\bOJ([LCS])(\d+)\s*\/\s*(\d+)/g, text, function (m) {
      var series = m[1] || m[4], issue = m[2] || m[5], page = m[3] || m[6];
      report({ ruleId: "eu-law", severity: "error", message: "Write Official Journal references with a space after ‘OJ’ but none between the series letter and the issue number.", found: m[0], suggestion: "OJ " + series + issue + "/" + page, ref: "4.4.1" });
    });
    eachMatch(/\bOJ\s*([LCS])\s*(\d+)\s*,\s*p\.?\s*(\d+)/g, text, function (m) {
      report({ ruleId: "eu-law", severity: "error", message: "Give the OJ issue and first page as issue/page.", found: m[0], suggestion: "OJ " + m[1] + m[2] + "/" + m[3], ref: "4.4.1" });
    });
    eachMatch(/\((\d{4})\)\s+OJ\b/g, text, function (m) {
      report({ ruleId: "eu-law", severity: "error", message: "The year before an OJ reference goes in square brackets.", found: m[0], suggestion: "[" + m[1] + "] OJ", ref: "4.4.1" });
    });
    // EU case numbers and ECLIs.
    var hasEcli = /\bEU:[CTF]:\d{4}:\d+/.test(text);
    eachMatch(/(\bCases?\s+)?\b([CTF])-(\d+)\/(\d{2})\b/g, text, function (m) {
      if (!m[1]) {
        report({ ruleId: "eu-law", severity: "warning", message: "Begin an EU case citation with ‘Case’ and the case number.", found: m[0], suggestion: "Case " + m[0], ref: "4.4.2" });
      }
      var yy = parseInt(m[4], 10);
      if (m[2] === "C" && yy >= 54 && yy <= 88) {
        report({ ruleId: "eu-law", severity: "error", message: "Don’t add ‘C-’ to EU cases registered before 1989.", found: m[2] + "-" + m[3] + "/" + m[4], suggestion: m[3] + "/" + m[4], ref: "4.4.2" });
      }
      if (!hasEcli && !/\[\d{4}\]\s+ECR/.test(text) && !/\(n\s+\d+\)/.test(text)) {
        report({ ruleId: "eu-law", severity: "warning", message: "Cite EU court decisions with their European Case Law Identifier (ECLI).", found: m[0].trim(), suggestion: "Add the ECLI after the case name, eg ‘Case C-403/03 Schempp v Finanzamt EU:C:2005:446’.", ref: "4.4.2" });
      }
    });
    eachMatch(/\bECLI:(EU:[CTF]:\d{4}:\d+)/g, text, function (m) {
      report({ ruleId: "eu-law", severity: "info", message: "OSCOLA writes the ECLI without the ‘ECLI:’ prefix.", found: m[0], suggestion: m[1], ref: "4.4.2" });
    });
    eachMatch(/(Opinion of AG [A-Z][\w’'-]+),?\s+(paras?\.?)\s+(\d+)/g, text, function (m) {
      report({ ruleId: "eu-law", severity: "error", message: "Pinpoint an Advocate General’s opinion to ‘point’, not ‘para’, after a comma.", found: m[0], suggestion: m[1] + ", point " + m[3], ref: "4.4.2" });
    });
    // European Court of Human Rights.
    eachMatch(/\b(?:App(?:lication)?\.?\s+(?:no|No|Nos|nos)\.?|Application\s+No\.?)\s*(?=\d)/g, text, function (m) {
      var fix = /Nos|nos/.test(m[0]) ? "App Nos " : "App No ";
      if (m[0] === fix) return;
      report({ ruleId: "eu-law", severity: "error", message: "Write the application number as ‘App No’.", found: m[0].trim(), suggestion: fix.trim(), ref: "4.4.4" });
    });
    eachMatch(/\bECHR\s+(?=App)/g, text, function (m) {
      report({ ruleId: "eu-law", severity: "error", message: "The court is ‘ECtHR’. ‘ECHR’ is the Convention.", found: "ECHR", suggestion: "ECtHR", ref: "4.4.4" });
    });
    eachMatch(/\(\d{4}\)\s+\d+\s+EHRR\s+\d+/g, text, function (m) {
      if (/\bApp\s+Nos?\b/.test(text)) return;
      report({ ruleId: "eu-law", severity: "info", message: "OSCOLA 5th edn cites ECtHR decisions by application number and date rather than a report series.", found: m[0], suggestion: "eg ‘Broniowski v Poland (Merits) (Judgment) [GC] ECtHR App No 31443/96 (22 June 2004)’", ref: "4.4.4" });
    });
  });

  // 3.2: books.
  rule("books", function (fn, ctx, report) {
    var text = fn.text;
    var PUB = "(?:" + PUBLISHERS + "|[A-Z][A-Za-z&]+(?: [A-Z][A-Za-z&]+)? (?:Press|Publishing))";
    // Edition after the publisher.
    eachMatch(new RegExp("\\(([^()]*?" + PUB + ")\\s+(\\d{4}),\\s*(\\d+(?:st|nd|rd|th)\\s+edn?\\.?)\\)", "g"), text, function (m) {
      report({ ruleId: "books", severity: "error", message: "The edition comes before the publisher and year.", found: m[0], suggestion: "(" + m[3].replace(/edn?\.?$/, "edn") + ", " + m[1] + " " + m[2] + ")", ref: "3.2.1" });
    });
    // Edition with no publisher.
    eachMatch(/\((\d+(?:st|nd|rd|th)\s+edn),?\s+(\d{4})\)/g, text, function (m) {
      report({ ruleId: "books", severity: "warning", message: "Give the publisher as well as the year.", found: m[0], suggestion: "(" + m[1] + ", Publisher " + m[2] + ")", ref: "3.2.1" });
    });
    // Editor markers.
    eachMatch(/\((Ed|Eds|Editor|Editors|editor|editors|Ed\.|Eds\.|eds\.|ed\.)\)/g, text, function (m) {
      var plural = /s\.?$/i.test(m[1]);
      report({ ruleId: "books", severity: "error", message: "Mark editors with ‘(ed)’ or ‘(eds)’.", found: m[0], suggestion: plural ? "(eds)" : "(ed)", ref: "3.2.3" });
    });
    eachMatch(/\b(?:edited by|ed by)\s+/g, text, function (m) {
      report({ ruleId: "books", severity: "warning", message: "Put the editor’s name first, followed by ‘(ed)’.", found: m[0].trim(), suggestion: "Name (ed)", ref: "3.2.3, 3.2.4" });
    });
    // 'in:' and capitalised 'In' before an edited collection.
    eachMatch(/[’'"”]\s+(In:?|in:)\s+(?=[A-Z])/g, text, function (m) {
      report({ ruleId: "books", severity: "error", message: "A chapter title is followed by ‘in’, lower case with no colon, then the editor.", found: m[1], suggestion: "in", ref: "3.2.4" });
    });
    // 'Vol', 'chapter', 'page', 'pg'.
    eachMatch(/\bVol\.?\s+(?=\d|[IVX]+\b)/g, text, function (m) {
      report({ ruleId: "books", severity: "warning", message: "Write ‘vol’ in lower case.", found: m[0].trim(), suggestion: "vol", ref: "3.2.1" });
    });
    eachMatch(/\b([Cc]hapters?)\s+(?=\d)/g, text, function (m) {
      var before = text.slice(0, m.index).replace(/\s+$/, "");
      // Only a pinpoint straight after a citation, eg '(OUP 2007) chapter 4'. Prose like 'in chapter 3 of this essay' is fine.
      if (!/\)\s*,?$/.test(before)) return;
      report({ ruleId: "books", severity: "error", message: "Pinpoint chapters with ‘ch’ (or ‘chs’).", found: m[1], suggestion: /s$/.test(m[1]) ? "chs" : "ch", ref: "3.1.3" });
    });
    eachMatch(/\b(pg\.?|pgs\.?|page|pages)\s+(\d+(?:\s*[–-]\s*\d+)?)/gi, text, function (m) {
      report({ ruleId: "books", severity: "error", message: "Page numbers stand alone, without ‘page’ or ‘pg’.", found: m[0], suggestion: m[2], ref: "3.1.3" });
    });
    // Book title in quotation marks.
    eachMatch(new RegExp("[‘'\"“]([^’'\"”]{3,})[’'\"”]\\s*\\((?:[^()]*?,\\s*)?" + PUB + "\\s+\\d{4}\\)", "g"), text, function (m) {
      report({ ruleId: "books", severity: "error", message: "Book titles are italicised, not put in quotation marks.", found: m[0].slice(0, 60), suggestion: "Italicise " + m[1] + " and remove the quotation marks.", ref: "3.1.2" });
    });
    // Book title not italicised (Word files only).
    if (fn.italics) {
      eachMatch(new RegExp(",\\s+([^,()‘’'\"“”]{4,}?)\\s+\\((?:[^()]*?,\\s*)?" + PUB + "\\s+\\d{4}\\)", "g"), text, function (m) {
        var start = m.index + m[0].indexOf(m[1]);
        if (/\b(?:Law Com|Cm|Cmnd|HC|HL)\b/.test(m[1])) return;
        if (!overlapsItalics(fn.italics, start, start + m[1].length)) {
          report({ ruleId: "books", severity: "warning", message: "Book titles are italicised.", found: m[1], suggestion: "Italicise the title.", ref: "3.1.2, 3.2.1" });
        }
      });
    }
  });

  // 3.3: journal articles.
  rule("articles", function (fn, ctx, report) {
    var text = fn.text;
    JOURNAL_FULL.forEach(function (j) {
      var re = new RegExp("([\\[(]\\d{4}[\\])](?:\\s+\\d+)?\\s+)(?:The\\s+)?" + j[0].replace(/'/g, "['’]") + "\\b", "g");
      eachMatch(re, text, function (m) {
        report({ ruleId: "articles", severity: "error", message: "Give the journal name in its abbreviated form.", found: m[0].slice(m[1].length).trim(), suggestion: j[1], ref: "3.3, 5.2.1" });
      });
    });
    eachMatch(/\(\d{4}\)\s+(?:vol\.?|Vol\.?|volume|Volume)\s+(\d+)/g, text, function (m) {
      report({ ruleId: "articles", severity: "error", message: "Give the volume number on its own, with no ‘vol’.", found: m[0], suggestion: m[0].replace(/\s+(?:vol\.?|Vol\.?|volume|Volume)\s+/, " "), ref: "3.3" });
    });
    eachMatch(/\(\d{4}\)\s+\d+\s*,?\s*(?:no\.?|No\.?|issue|Issue)\s*\d+/g, text, function (m) {
      report({ ruleId: "articles", severity: "warning", message: "Leave out the issue number unless page numbers restart in each issue. If you need it, put it in brackets after the volume, eg 72(4).", found: m[0], suggestion: m[0].replace(/\s*,?\s*(?:no\.?|No\.?|issue|Issue)\s*\d+/, ""), ref: "3.3" });
    });
    eachMatch(new RegExp("\\(\\d{4}\\)\\s+\\d+\\s*\\(\\d+\\)\\s+(?=" + JOURNALS + ")", "g"), text, function (m) {
      report({ ruleId: "articles", severity: "info", message: "Issue numbers are only given when page numbers restart in each issue, which is unusual.", found: m[0].trim(), suggestion: m[0].trim().replace(/\(\d+\)$/, ""), ref: "3.3" });
    });
    segments(text).forEach(function (seg) {
      if (looksLikeCase(seg.text)) return;
      var jm = new RegExp("[\\[(]\\d{4}[\\])]\\s+(?:\\d+\\s+)?(?:" + JOURNALS + ")\\s+(\\d+)(\\s+(\\d+))?(?=\\s*[.;]?\\s*$)").exec(seg.text);
      if (!jm) return;
      var hasQuotes = /[‘'"“]/.test(seg.text.slice(0, jm.index));
      if (!hasQuotes && /,/.test(seg.text.slice(0, jm.index))) {
        report({ ruleId: "articles", severity: "warning", message: "Put the article title in single inverted commas.", found: seg.text.slice(0, jm.index).trim().slice(-50), suggestion: "Author, ‘Title of the Article’ " + jm[0].trim(), ref: "3.1.2, 3.3" });
      }
      if (jm[2]) {
        report({ ruleId: "articles", severity: "error", message: "Put a comma between the first page of the article and the pinpoint.", found: jm[1] + jm[2], suggestion: jm[1] + ", " + jm[3], ref: "3.3" });
      }
    });
    // Article title italicised (Word files only).
    if (fn.italics) {
      eachMatch(/‘([^’]{4,})’\s*(?=[\[(]\d{4}[\])])/g, text, function (m) {
        if (overlapsItalics(fn.italics, m.index + 1, m.index + 1 + m[1].length)) {
          report({ ruleId: "articles", severity: "warning", message: "Article titles are not italicised. Single inverted commas are enough.", found: m[0].trim(), suggestion: "Remove the italics.", ref: "3.1.2" });
        }
      });
    }
  });

  // 3.7.1, 3.7.7: websites and online sources.
  rule("online-sources", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/\b(Available\s+(?:at|from|online)\s*:?|\[online\]|\[Online\]|URL\s*:|Online\s*:)\s*/g, text, function (m) {
      report({ ruleId: "online-sources", severity: "error", message: "OSCOLA doesn’t use phrases like ‘Available at:’ or ‘[online]’. Just give the link in angled brackets.", found: m[1], suggestion: "Delete it.", ref: "3.7.1" });
    });
    eachMatch(new RegExp("\\baccessed\\s+(\\d{1,2})(st|nd|rd|th)\\s+(" + MONTHS + ")\\s+(\\d{4})", "g"), text, function (m) {
      report({ ruleId: "online-sources", severity: "error", message: "Write dates without ‘st’, ‘nd’ or ‘th’.", found: m[0], suggestion: "accessed " + m[1] + " " + m[3] + " " + m[4], ref: "3.7.1" });
    });
    eachMatch(new RegExp("\\baccessed\\s+(" + MONTHS + ")\\s+(\\d{1,2}),?\\s+(\\d{4})", "g"), text, function (m) {
      report({ ruleId: "online-sources", severity: "error", message: "Write the date as day, month, year.", found: m[0], suggestion: "accessed " + m[2] + " " + m[1] + " " + m[3], ref: "3.7.1" });
    });
    eachMatch(/<?(https?:\/\/[^\s>]+\.pdf)>?/gi, text, function (m) {
      report({ ruleId: "online-sources", severity: "info", message: "OSCOLA 5th edn says not to cite PDF files or other downloads. Cite the publication itself, or the web page that hosts it.", found: m[1], suggestion: "Cite the report or page, preferably with a Perma.cc link.", ref: "3.7.1" });
    });
    eachMatch(/\b(?:doi|DOI)\s*:\s*(10\.\S+?)(?=[.,;]?\s|[.,;]?$)/g, text, function (m) {
      if (/^DOI: /.test(m[0])) return;
      report({ ruleId: "online-sources", severity: "info", message: "OSCOLA’s examples write DOIs as ‘DOI: 10.…’.", found: m[0], suggestion: "DOI: " + m[1], ref: "3.7.1" });
    });
    eachMatch(/\(\s*(?:(?:[Ll]ast\s+)?(?:[Vv]isited|[Rr]etrieved|[Vv]iewed)(?:\s+on)?)\s+[^)]*\)|\b(?:[Vv]isited|[Rr]etrieved|[Vv]iewed)\s+(?:on\s+)?\d{1,2}\s/g, text, function (m) {
      report({ ruleId: "online-sources", severity: "error", message: "Use ‘accessed’ followed by the date, outside brackets.", found: m[0].trim(), suggestion: "accessed 21 July 2026", ref: "3.7.1" });
    });
  });

  // 1.1.4: order of sources and 'See also'.
  rule("citation-order", function (fn, ctx, report) {
    var text = fn.text;
    eachMatch(/;\s+(see also|See also)\s+/g, text, function (m) {
      report({ ruleId: "citation-order", severity: "warning", message: "Less directly relevant sources go in a new sentence that begins ‘See also’, not after a semicolon.", found: m[0].trim(), suggestion: ". See also", ref: "1.1.4" });
    });
    eachMatch(/;\s+and\s+(?=[A-Z])/g, text, function (m) {
      report({ ruleId: "citation-order", severity: "warning", message: "Don’t put ‘and’ before the last citation in a list. Semicolons are enough.", found: m[0].trim(), suggestion: ";", ref: "1.1.4" });
    });
    // Cases of the same kind in chronological order (only an unbroken run with no indicators).
    var prevYear = null, prevSeg = null;
    segments(text).forEach(function (seg) {
      var t = seg.text.trim();
      if (/^(?:See|see|cf|eg|ie|But|but|contra)\b/.test(t) || !looksLikeCase(t) || /\(n\s+\d+\)/.test(t)) { prevYear = null; return; }
      var y = /[\[(](\d{4})[\])]/.exec(t);
      if (!y) { prevYear = null; return; }
      var year = parseInt(y[1], 10);
      if (prevYear !== null && year < prevYear) {
        report({ ruleId: "citation-order", severity: "info", message: "When several cases support the same point, OSCOLA lists them in date order, oldest first, unless one is more directly relevant.", found: prevSeg.slice(0, 40) + "… then " + t.slice(0, 40) + "…", suggestion: "Put the " + year + " case before the " + prevYear + " one, or move the less relevant one into a ‘See also’ sentence.", ref: "1.1.4" });
      }
      prevYear = year;
      prevSeg = t;
    });
  });

  // 1.2.1: defining a short form for legislation, eg (‘SARAH’).
  rule("short-forms", function (fn, ctx, report) {
    var JURISDICTIONS = /^(?:UK|NSW|NZ|NI|US|USA|Cth|Vic|Qld|WA|SA|Tas|ACT|NT|Ireland|Scotland|Wales|England|EU|ROI)$/;
    eachMatch(/\b(?:Act|Regulations|Order|Rules|Measure)\s+\d{4}\s+\(((?:[A-Z][A-Za-z]*|\([A-Za-z]+\))+(?:\s+\d{4})?)\)/g, fn.text, function (m) {
      var inner = m[1];
      if (JURISDICTIONS.test(inner)) return;
      if (!/\d/.test(inner) && inner.replace(/[^A-Z]/g, "").length < 3) return;
      report({ ruleId: "short-forms", severity: "warning", message: "When you define a short form, put it in single inverted commas inside the brackets.", found: "(" + inner + ")", suggestion: "(‘" + inner + "’)", ref: "1.2.1" });
    });
  });

  // 3.7.1: website names are italicised (Word files only).
  rule("website-name-italics", function (fn, ctx, report) {
    if (!fn.italics) return;
    eachMatch(new RegExp("[’'”\"]\\s*\\(([^,()]{2,60}),\\s*\\d{1,2}\\s+(?:" + "January|February|March|April|May|June|July|August|September|October|November|December" + ")\\s+\\d{4}[^)]*\\)\\s*(?=<|DOI|https?:)", "g"), fn.text, function (m) {
      var start = m.index + m[0].indexOf(m[1]);
      if (!overlapsItalics(fn.italics, start, start + m[1].length)) {
        report({ ruleId: "website-name-italics", severity: "warning", message: "The name of the website or blog is italicised.", found: m[1], suggestion: "Italicise " + m[1] + ".", ref: "3.7.1" });
      }
    });
  });

  // Italics (only for .docx, where formatting is known).
  rule("italics", function (fn, ctx, report) {
    if (!fn.italics) return;
    var text = fn.text;
    eachMatch(/\b[A-Z][A-Za-z’'()\- ]*?\bAct\s+\d{4}\b/g, text, function (m) {
      // Only an Act cited on its own: not one named inside an italic report or book title.
      var lead = text.slice(0, m.index);
      if (!/(?:^|;\s*|\.\s+)(?:(?:See(?: also)?|see|cf|eg|ie)\s+)?$/.test(lead)) return;
      if (overlapsItalics(fn.italics, m.index + m[0].length - 8, m.index + m[0].length)) {
        report({ ruleId: "italics", severity: "warning", message: "Titles of statutes are not italicised.", found: m[0], suggestion: "Remove the italics.", ref: "2.4.1" });
      }
    });
    segments(text).forEach(function (seg) {
      var vm = /\S\s(v)\s\S/.exec(seg.text);
      if (!vm) return;
      if (!/[\[(]\d{4}[\])]/.test(seg.text)) return; // not followed by a citation
      var pos = seg.offset + vm.index + 2;
      if (inItalics(fn.italics, pos, pos + 1) === false) {
        report({ ruleId: "italics", severity: "warning", message: "Case names are italicised.", found: seg.text.trim().slice(0, 50), suggestion: "Italicise the case name (not the rest of the citation).", ref: "2.1.1" });
      }
      MNC_RE.lastIndex = 0;
      var mnc = MNC_RE.exec(seg.text);
      MNC_RE.lastIndex = 0;
      if (mnc && overlapsItalics(fn.italics, seg.offset + mnc.index, seg.offset + mnc.index + mnc[0].length)) {
        report({ ruleId: "italics", severity: "warning", message: "Only the case name is italicised, not the citation.", found: mnc[0], suggestion: "Remove the italics from the citation.", ref: "2.1.1" });
      }
    });
  });

  // ---------------------------------------------------------------- public

  // Rules about the structure of a citation shouldn't look inside the titles
  // of articles and chapters, which are quoted as published (eg a title that
  // contains 'Sch.3 para.2(c)' or a case name). These rules see the footnote
  // with quoted titles blanked out; positions stay the same.
  var MASKED_RULES = {
    "abbreviation-full-stops": 1, "statutes": 1, "pinpoints": 1, "ranges": 1, "case-names": 1,
    "latin-gadgets": 1, "indicators": 1, "year-brackets": 1, "neutral-citation": 1,
    "court-identifier": 1, "eu-law": 1, "eu-cases": 1, "italics": 1, "citation-order": 1, "short-forms": 1
  };
  var TITLE_RE = /(^|[,;:(]\s*|\s)([‘'"“])(?=\S)([^\n]*?\S)([’'"”])(?=\s*(?:[\[(]\d{4}|in\s|\(|<|DOI|$))/g;
  function maskTitles(text) {
    return text.replace(TITLE_RE, function (all, pre, open, inner, close) {
      return pre + open + inner.replace(/[^\s]/g, "·") + close;
    });
  }

  function checkFootnotes(footnotes) {
    var issues = [];
    footnotes.forEach(function (fn, index) {
      var masked = { number: fn.number, text: maskTitles(fn.text), italics: fn.italics, label: fn.label };
      var ctx = { all: footnotes, index: index };
      RULES.forEach(function (r) {
        try {
          r.run(MASKED_RULES[r.id] ? masked : fn, ctx, function (issue) {
            issue.footnote = fn.number;
            issues.push(issue);
          });
        } catch (e) {
          // One broken rule should never stop the rest of the report.
          if (typeof console !== "undefined") console.error("Rule " + r.id + " failed", e);
        }
      });
    });
    return issues;
  }

  // Turn pasted text into footnotes. Each non-empty line is one footnote.
  // A leading number ("12 ", "12. ", "12) ", "[12] ") is used as the footnote
  // number; otherwise lines are numbered 1, 2, 3…
  function parsePasted(text) {
    var lines = String(text).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var next = 1;
    return lines.map(function (line) {
      var m = /^(?:\[(\d{1,3})\]|(\d{1,3})[.)]?)\s+(?=\S)/.exec(line);
      var number = next;
      var body = line;
      if (m) {
        number = parseInt(m[1] || m[2], 10);
        body = line.slice(m[0].length);
      }
      next = number + 1;
      return { number: number, text: body, italics: null };
    });
  }

  return {
    EDITION: EDITION,
    checkFootnotes: checkFootnotes,
    parsePasted: parsePasted,
    ruleIds: RULES.map(function (r) { return r.id; })
  };
});
