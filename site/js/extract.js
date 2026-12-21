/*
 * Reads footnotes (and endnotes) out of a .docx file, in the browser.
 *
 * mammoth.js converts the document to HTML. We never insert that HTML into
 * the page: it is parsed with DOMParser, which builds an inert document
 * (scripts don't run, images don't load), and we only read its text and
 * which parts are in italics.
 */
(function (root) {
  "use strict";

  var MAX_BYTES = 20 * 1024 * 1024;

  function isItalic(node, stopAt) {
    for (var el = node.parentNode; el && el !== stopAt; el = el.parentNode) {
      if (el.nodeName === "EM" || el.nodeName === "I") return true;
    }
    return false;
  }

  // Walk the text inside one footnote <li>, building plain text plus a list
  // of [start, end] character ranges that are italic.
  function readNote(li, doc) {
    // Drop mammoth's "↑" back-links.
    Array.prototype.slice.call(li.querySelectorAll("a[href^='#footnote-ref'], a[href^='#endnote-ref']"))
      .forEach(function (a) { a.parentNode.removeChild(a); });

    var text = "";
    var italics = [];
    var walker = doc.createTreeWalker(li, 4 /* NodeFilter.SHOW_TEXT */);
    var node;
    var firstPara = true;
    var lastP = null;
    while ((node = walker.nextNode())) {
      // Separate paragraphs within one footnote with a space.
      var p = node.parentNode.closest ? node.parentNode.closest("p") : null;
      if (p && p !== lastP) {
        if (!firstPara && text && !/\s$/.test(text)) text += " ";
        firstPara = false;
        lastP = p;
      }
      var chunk = node.nodeValue.replace(/[\u00a0\s]+/g, " ");
      if (!chunk) continue;
      var start = text.length;
      text += chunk;
      if (isItalic(node, li)) {
        var last = italics[italics.length - 1];
        if (last && last[1] === start) last[1] = text.length;
        else italics.push([start, text.length]);
      }
    }
    // Trim, shifting italic ranges to match.
    var lead = text.length - text.replace(/^\s+/, "").length;
    var trimmed = text.trim();
    italics = italics
      .map(function (r) { return [Math.max(0, r[0] - lead), Math.min(trimmed.length, r[1] - lead)]; })
      .filter(function (r) { return r[1] > r[0]; });
    return { text: trimmed, italics: italics };
  }

  function extractFromHtml(html) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var notes = [];
    var items = doc.querySelectorAll("li[id^='footnote-'], li[id^='endnote-']");
    var counters = { footnote: 0, endnote: 0 };
    Array.prototype.forEach.call(items, function (li) {
      var kind = li.id.indexOf("endnote") === 0 ? "endnote" : "footnote";
      counters[kind]++;
      var note = readNote(li, doc);
      if (!note.text) return;
      notes.push({ kind: kind, number: counters[kind], text: note.text, italics: note.italics });
    });
    // Essays use footnotes or endnotes. If a document somehow has both,
    // check the footnotes (numbers would otherwise clash).
    var kind = counters.footnote > 0 ? "footnote" : "endnote";
    return notes
      .filter(function (n) { return n.kind === kind; })
      .map(function (n) { return { number: n.number, text: n.text, italics: n.italics }; });
  }

  function extractFootnotes(file) {
    if (!file) return Promise.reject(new Error("No file chosen."));
    if (!/\.docx$/i.test(file.name)) {
      return Promise.reject(new Error("Please choose a Word .docx file. Older .doc files and PDFs can’t be read. In Word, use File › Save As › Word Document (.docx)."));
    }
    if (file.size > MAX_BYTES) {
      return Promise.reject(new Error("That file is over 20 MB. Try saving a copy without images."));
    }
    if (typeof root.mammoth === "undefined") {
      return Promise.reject(new Error("The Word reader didn’t load. Please refresh the page."));
    }
    return file.arrayBuffer().then(function (buffer) {
      return root.mammoth.convertToHtml(
        { arrayBuffer: buffer },
        {
          // We only need text and italics, so skip images entirely.
          convertImage: root.mammoth.images.imgElement(function () { return Promise.resolve({ src: "" }); })
        }
      );
    }).then(function (result) {
      return extractFromHtml(result.value);
    }).catch(function (err) {
      if (err && /zip|central directory|end of data/i.test(String(err.message))) {
        throw new Error("That doesn’t look like a valid .docx file. Try opening it in Word and saving it again.");
      }
      throw err;
    });
  }

  root.OscolaExtract = { extractFootnotes: extractFootnotes, extractFromHtml: extractFromHtml };
})(typeof self !== "undefined" ? self : this);
