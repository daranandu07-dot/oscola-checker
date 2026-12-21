#!/usr/bin/env python3
"""Builds site/samples/sample-essay.docx: a short essay with real Word
footnotes (some correct, some with deliberate OSCOLA mistakes) and italics. The
pinpoints are illustrative: the file is for testing citation format only.
Run: python3 tools/make-sample-docx.py"""
import os
import zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "site", "samples", "sample-essay.docx")

# Each footnote is a list of (text, italic) runs.
FOOTNOTES = [
    [("Donoghue v Stevenson", True), (" [1932] AC 562.", False)],
    [("Ibid 580.", False)],
    [("Caparo Industries plc v Dickman", True), (" (1990) 2 AC 605 (HL).", False)],
    [("Robinson v Chief Constable of West Yorkshire Police", True), (" [2018] UKSC 4 [2018] AC 736, para 21.", False)],
    [("Human Rights Act 1998", True), (" section 3.", False)],
    [("J.G. Fleming, ", False), ("The Law of Torts", True), (" (9th ed, LBC 1998) p 151.", False)],
    [("Andrew Burrows, \u201cA New Dawn for the Law of Illegality\u201d in Sarah Green and Alan Bogg (eds), ", False),
     ("Illegality after Patel v Mirza", True), (" (Hart Publishing, 2018).", False)],
    [("Robinson", True), (" (n 4) [69].", False)],
    [("See above.", False)],
    [("Donal Nolan, \u2018Deconstructing the Duty of Care\u2019 (2013) 129 LQR 559, 562", False)],
]

BODY = [
    "The modern law of negligence is usually traced to the House of Lords\u2019 decision in Donoghue v Stevenson.",
    "Lord Atkin\u2019s neighbour principle was stated in broad terms.",
    "Later courts preferred a more incremental approach.",
    "The Supreme Court has since said that no general test applies to every case.",
    "Public authorities must also act compatibly with Convention rights.",
    "Academic commentary has long criticised the idea of a single test.",
    "Similar debates about broad tests have taken place in other areas of private law.",
    "The court in Robinson returned to established categories.",
    "This point was made earlier.",
    "Some writers argue the duty concept should be broken up altogether.",
]

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

def run(text, italic=False, style=None):
    props = ""
    if style or italic:
        props = "<w:rPr>" + (f'<w:rStyle w:val="{style}"/>' if style else "") + ("<w:i/>" if italic else "") + "</w:rPr>"
    return f'<w:r>{props}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'

def ref_run(i):
    return f'<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="{i}"/></w:r>'

paras = ['<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>' + run("Is There Still a Duty of Care Test?") + "</w:p>"]
for i, sentence in enumerate(BODY, start=1):
    paras.append("<w:p>" + run(sentence) + ref_run(i) + "</w:p>")
document = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {W}><w:body>{"".join(paras)}<w:sectPr/></w:body></w:document>'

notes = [
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>',
    '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>',
]
for i, runs in enumerate(FOOTNOTES, start=1):
    body = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' + run(" ")
    body += "".join(run(t, it) for t, it in runs)
    notes.append(f'<w:footnote w:id="{i}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>{body}</w:p></w:footnote>')
footnotes = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes {W}>{"".join(notes)}</w:footnotes>'

content_types = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>'''
rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>'''
doc_rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>'''
styles = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles {W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
</w:styles>'''

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", content_types)
    z.writestr("_rels/.rels", rels)
    z.writestr("word/document.xml", document)
    z.writestr("word/_rels/document.xml.rels", doc_rels)
    z.writestr("word/footnotes.xml", footnotes)
    z.writestr("word/styles.xml", styles)
print("wrote", os.path.normpath(OUT))
