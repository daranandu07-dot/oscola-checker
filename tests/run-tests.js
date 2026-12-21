#!/usr/bin/env node
/*
 * Runs the OSCOLA rules against tests/footnotes.json.
 *   node tests/run-tests.js           summary
 *   node tests/run-tests.js --verbose  every issue found
 */
"use strict";

var path = require("path");
var rules = require(path.join(__dirname, "..", "site", "js", "rules.js"));
var data = require(path.join(__dirname, "footnotes.json"));
var verbose = process.argv.indexOf("--verbose") !== -1;

var failures = 0;
var passes = 0;

function fail(msg) { failures++; console.log("  FAIL  " + msg); }
function pass(msg) { passes++; if (verbose) console.log("  ok    " + msg); }
function describe(issue) {
  return "[" + issue.severity + "] " + issue.ruleId + ": " + issue.message + "  found: " + issue.found;
}

// 1. Correct footnotes, checked together as one document so that
//    cross-citations like "(n 1)" resolve.
console.log("Correct footnotes (expect no errors or warnings)");
var correct = data.correct.map(function (f) { return { number: f.number, text: f.text, italics: null }; });
var issues = rules.checkFootnotes(correct);
correct.forEach(function (f) {
  var bad = issues.filter(function (i) { return i.footnote === f.number && i.severity !== "info"; });
  if (bad.length) {
    fail("fn " + f.number + ": " + f.text);
    bad.forEach(function (i) { console.log("        " + describe(i)); });
  } else {
    pass("fn " + f.number);
  }
});

// 2. Incorrect footnotes. Each is checked after a placeholder footnote 1 so
//    that "ibid" has something to point back to.
console.log("Incorrect footnotes (expect the listed rule to fire)");
data.incorrect.forEach(function (f) {
  var doc = [{ number: 1, text: "Robert Stevens, Torts and Rights (OUP 2007).", italics: null }];
  doc.push({ number: f.number, text: f.text, italics: null });
  var found = rules.checkFootnotes(doc).filter(function (i) { return i.footnote === f.number; });
  var ids = found.map(function (i) { return i.ruleId; });
  var missing = f.expect.filter(function (id) { return ids.indexOf(id) === -1; });
  if (missing.length) {
    fail("fn " + f.number + " expected " + missing.join(", ") + ": " + f.text);
    found.forEach(function (i) { console.log("        got " + describe(i)); });
  } else {
    pass("fn " + f.number + " → " + f.expect.join(", "));
    if (verbose) found.forEach(function (i) { console.log("        " + describe(i) + "  fix: " + i.suggestion); });
  }
});

// 3. Italics (only known for .docx uploads).
console.log("Italics");
data.italics.forEach(function (f) {
  var found = rules.checkFootnotes([{ number: f.number, text: f.text, italics: f.italics }])
    .filter(function (i) { return i.severity !== "info"; })
    .filter(function (i) { return i.ruleId === (f.rule || "italics"); });
  var ok = f.expect.length ? found.length > 0 : found.length === 0;
  if (ok) pass("italics " + f.number + " (" + f.note + ")");
  else {
    fail("italics " + f.number + " (" + f.note + ")");
    found.forEach(function (i) { console.log("        got " + describe(i)); });
  }
});

// 4. ibid suggestions name the right short form and footnote.
console.log("ibid suggestions");
var chain = ["Page v Smith [1996] AC 155 (HL).", "Ibid 170.", "Ibid.", "Robert Stevens, Torts and Rights (OUP 2007).", "Stevens (n 4) 45.", "Ibid [12]."]
  .map(function (t, i) { return { number: i + 1, text: t, italics: null }; });
var sugg = {};
rules.checkFootnotes(chain).forEach(function (i) { if (i.ruleId === "no-ibid") sugg[i.footnote] = i.suggestion; });
[[2, "‘Page (n 1) 170’"], [3, "‘Page (n 1)’"], [6, "‘Stevens (n 4) [12]’"]].forEach(function (c) {
  if (sugg[c[0]] && sugg[c[0]].indexOf(c[1]) === 0) pass("ibid fn " + c[0] + " → " + c[1]);
  else fail("ibid fn " + c[0] + " expected " + c[1] + " got " + sugg[c[0]]);
});

// 5. Pasted text parsing.
console.log("Pasted text");
var parsed = rules.parsePasted("1 Page v Smith [1996] AC 155 (HL).\n\n2. Ibid.\n[2009] UKHL 5, [2009] AC 564.\n7) See n 1.");
var nums = parsed.map(function (p) { return p.number; }).join(",");
if (nums === "1,2,3,7" && parsed[2].text.indexOf("[2009] UKHL 5") === 0) pass("parsePasted numbering");
else fail("parsePasted numbering gave " + nums + " / " + JSON.stringify(parsed[2]));

console.log("\n" + passes + " passed, " + failures + " failed");
process.exit(failures ? 1 : 0);
